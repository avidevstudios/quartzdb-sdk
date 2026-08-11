const fs = require('fs');

const DEFAULT_ENV = `# Postgres — the "control plane" database (users, projects, sessions).
# Each project also gets its OWN isolated Postgres container, created at
# runtime via the Docker Engine API (see lib/docker-orchestrator.js) —
# this .env only configures the control-plane DB.
DATABASE_URL=postgres://quartz:quartz@localhost:5432/quartz

# MinIO (S3-compatible object storage)
S3_ENDPOINT=http://localhost:9000
S3_REGION=us-east-1
S3_ACCESS_KEY=quartz
S3_SECRET_KEY=quartz12345
S3_BUCKET=quartz-storage

# Docker Engine API socket (default on Linux/macOS with Docker Desktop)
DOCKER_SOCKET=/var/run/docker.sock

# Resend (transactional email — get a real key at resend.com)
RESEND_API_KEY=

# App
PORT=3000
SESSION_SECRET=change-me-to-something-random
`;

if (!fs.existsSync('.env.example')) {
  fs.writeFileSync('.env.example', DEFAULT_ENV, 'utf-8');
  console.log('ok .env.example created from scratch (it did not exist)');
} else {
  let env = fs.readFileSync('.env.example', 'utf-8');
  if (!env.includes('RESEND_API_KEY')) {
    env = env.replace('# App', '# Resend (transactional email — get a real key at resend.com)\nRESEND_API_KEY=\n\n# App');
    fs.writeFileSync('.env.example', env, 'utf-8');
    console.log('ok RESEND_API_KEY added to existing .env.example');
  } else {
    console.log('- already present');
  }
}
