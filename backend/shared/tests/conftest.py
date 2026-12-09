import os

os.environ.update(
    ENVIRONMENT="test",
    JWT_SECRET="test-jwt-secret-0123456789abcdef0123456789",
    INTERNAL_SERVICE_KEY="test-internal-key-0123456789abcdef01234",
)
