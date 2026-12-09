from app.models import Job, JobSource, JobStatus


def can_submit_proof(job: Job) -> bool:
    if job.job_source is JobSource.EXTERNAL_LOCAL_WORKER and job.status is JobStatus.OPEN:
        return True
    return job.status in (JobStatus.ASSIGNED, JobStatus.IN_PROGRESS)
