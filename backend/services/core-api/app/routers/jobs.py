from uuid import UUID

from fastapi import APIRouter, Request
from sqlalchemy import func, or_, select

from app.deps import AuthUser, Limit, Offset, Resident, Session
from app.models import Asset, Home, Job, JobProof, JobSource, JobStatus, User
from app.schemas import (
    JobApprove,
    JobApproveOut,
    JobAssign,
    JobCreate,
    JobDetail,
    JobOut,
    Page,
    ProofSubmit,
    ProofSubmitOut,
    TokenPath,
    WorkerJobCard,
)
from app.services.access import (
    get_owned_home,
    get_visible_job,
    lock_owned_job,
    require_asset_in_home,
)
from app.services.completion import complete_job
from app.services.escrow import escrow_exists, lock_proof, request_release
from app.services.proof import can_submit_proof
from app.tokens import new_secret_token
from homecare_shared.db import utcnow
from homecare_shared.exceptions import AppError, ConflictError, NotFoundError

router = APIRouter(tags=["jobs"])

LINK_OPEN_STATUSES = {
    JobStatus.OPEN, JobStatus.ASSIGNED, JobStatus.IN_PROGRESS, JobStatus.PROOF_SUBMITTED,
}


def _invalid_status(job: Job, action: str) -> ConflictError:
    return ConflictError(
        f"Cannot {action} a job with status {job.status}",
        error_code="INVALID_JOB_STATUS",
        details={"status": job.status},
    )


@router.post("/jobs", status_code=201, response_model=JobOut)
async def create_job(body: JobCreate, user: Resident, session: Session) -> Job:
    await get_owned_home(session, body.home_id, user)
    if body.asset_id:
        await require_asset_in_home(session, body.asset_id, body.home_id)
    job = Job(created_by_id=user.user_id, **body.model_dump())
    session.add(job)
    await session.commit()
    return job


@router.get("/jobs")
async def list_jobs(
    user: AuthUser,
    session: Session,
    home_id: UUID | None = None,
    status: JobStatus | None = None,
    limit: Limit = 20,
    offset: Offset = 0,
) -> Page[JobOut]:
    """Jobs in the caller's homes, plus jobs assigned to the caller."""
    query = (
        select(Job)
        .join(Home, Home.id == Job.home_id)
        .where(or_(Home.owner_id == user.user_id, Job.worker_id == user.user_id))
    )
    if home_id:
        query = query.where(Job.home_id == home_id)
    if status:
        query = query.where(Job.status == status)
    total = await session.scalar(select(func.count()).select_from(query.subquery()))
    jobs = await session.scalars(
        query.order_by(Job.created_at.desc(), Job.id).limit(limit).offset(offset)
    )
    return Page(
        items=[JobOut.model_validate(job) for job in jobs],
        total=total or 0,
        limit=limit,
        offset=offset,
    )


@router.get("/jobs/{job_id}", response_model=JobDetail)
async def get_job(job_id: UUID, user: AuthUser, session: Session) -> Job:
    return await get_visible_job(session, job_id, user)


@router.patch("/jobs/{job_id}/assign", response_model=JobOut)
async def assign_worker(
    job_id: UUID, body: JobAssign, request: Request, user: AuthUser, session: Session
) -> Job:
    job = await lock_owned_job(session, job_id, user)
    if job.job_source is not JobSource.PLATFORM_BOOKED:
        raise ConflictError(
            "Only platform-booked jobs take a platform worker", error_code="NOT_PLATFORM_JOB"
        )
    if job.status not in (JobStatus.OPEN, JobStatus.ASSIGNED):
        raise _invalid_status(job, "assign a worker to")
    worker = await session.get(User, body.worker_id)
    if worker is None or worker.deleted_at or worker.role != "technician":
        raise NotFoundError("Worker not found")
    if job.worker_id != worker.id:
        if job.worker_id is not None:
            # The escrow pays the worker it was created for.
            if await escrow_exists(request.app.state.escrow_client, job_id):
                raise ConflictError(
                    "The worker cannot change once the job has an escrow",
                    error_code="ESCROW_EXISTS",
                )
            # The previous worker's link must stop working.
            job.worker_magic_token = new_secret_token()
        job.worker_id = worker.id
    job.status = JobStatus.ASSIGNED
    await session.commit()
    return job


@router.get("/worker-link/{worker_magic_token}")
async def get_worker_job_card(worker_magic_token: TokenPath, session: Session) -> WorkerJobCard:
    """No login: the token is the credential."""
    row = (
        await session.execute(
            select(Job, Home, Asset)
            .join(Home, Home.id == Job.home_id)
            .outerjoin(Asset, Asset.id == Job.asset_id)
            .where(Job.worker_magic_token == worker_magic_token)
        )
    ).one_or_none()
    if row is None:
        raise NotFoundError("This link is not valid")
    job, home, asset = row
    _require_link_open(job)
    return WorkerJobCard(
        title=job.title,
        description=job.description,
        category=job.category,
        job_source=job.job_source,
        status=job.status,
        home_nickname=home.nickname,
        society_name=home.society_name,
        flat_number=home.flat_number,
        city=home.city,
        asset_brand=asset.brand if asset else None,
        asset_model_number=asset.model_number if asset else None,
        can_submit_proof=can_submit_proof(job),
    )


@router.post("/worker-link/{worker_magic_token}/submit-proof", status_code=201)
async def submit_proof(
    worker_magic_token: TokenPath, body: ProofSubmit, request: Request, session: Session
) -> ProofSubmitOut:
    """No login: the token is the credential."""
    job = await session.scalar(
        select(Job).where(Job.worker_magic_token == worker_magic_token).with_for_update()
    )
    if job is None:
        raise NotFoundError("This link is not valid")
    _require_link_open(job)
    if not can_submit_proof(job):
        raise _invalid_status(job, "submit proof for")

    proof = JobProof(job_id=job.id, **body.model_dump(exclude={"final_amount_inr"}))
    if job.job_source is JobSource.EXTERNAL_LOCAL_WORKER:
        if not (body.external_worker_name and body.external_worker_phone):
            raise AppError(
                "external_worker_name and external_worker_phone are required for this job",
                status_code=422,
                error_code="WORKER_DETAILS_REQUIRED",
            )
    else:
        proof.submitted_by_worker_id = job.worker_id
        proof.external_worker_name = proof.external_worker_phone = None
    session.add(proof)
    job.final_amount_inr = body.final_amount_inr
    job.status = JobStatus.PROOF_SUBMITTED
    await session.commit()
    if job.job_source is JobSource.PLATFORM_BOOKED:
        await lock_proof(request.app.state.escrow_client, job.id)
    return ProofSubmitOut(status=job.status)


def _require_link_open(job: Job) -> None:
    if job.status not in LINK_OPEN_STATUSES:
        raise AppError("This link has expired", status_code=410, error_code="LINK_EXPIRED")


@router.post("/jobs/{job_id}/approve")
async def approve_job(
    job_id: UUID,
    request: Request,
    user: AuthUser,
    session: Session,
    body: JobApprove | None = None,
) -> JobApproveOut:
    """External jobs complete here and get a warranty (`warranty_days`).

    Platform jobs become APPROVED and their escrow is asked to release; the
    event worker completes them once it has (`warranty_days` is not used). That
    call runs after the commit, so escrow-service sees the approved job when it
    checks back, and approving again retries a release that failed.
    """
    job = await lock_owned_job(session, job_id, user)
    is_platform = job.job_source is JobSource.PLATFORM_BOOKED
    is_retry = is_platform and job.status is JobStatus.APPROVED
    if job.status is not JobStatus.PROOF_SUBMITTED and not is_retry:
        raise _invalid_status(job, "approve")
    if job.proof is None or job.final_amount_inr is None:
        raise ConflictError("This job has no proof to approve", error_code="PROOF_MISSING")

    if not is_retry:
        now = utcnow()
        job.proof.approved_at = now
        job.proof.approved_by_id = user.user_id
        if is_platform:
            job.status = JobStatus.APPROVED
        else:
            await complete_job(session, job, (body or JobApprove()).warranty_days, now)
    final_amount_inr = job.final_amount_inr
    await session.commit()

    released = False
    if is_platform:
        released = await request_release(
            request.app.state.escrow_client, job_id, user.user_id, final_amount_inr
        )
    job = await get_visible_job(session, job_id, user)
    return JobApproveOut(job=JobDetail.model_validate(job), escrow_release_requested=released)
