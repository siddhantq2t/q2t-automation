# Running Q2T Automation Framework in Docker

This guide explains how to run the Q2T Automation Framework with Docker, allowing you to access the dashboard and run tests in a containerized environment.

## Prerequisites

- Docker installed on your system
- Docker Compose (optional, but recommended)

## Quick Start

### Option 1: Using Docker Compose (Recommended)

1. **Build and start the container:**
   ```bash
   cd q2t-automation
   docker-compose up --build
   ```

2. **Access the Dashboard:**
   - Open your browser and navigate to: `http://localhost:3002`
   - The dashboard will be accessible from your host machine

3. **Stop the container:**
   ```bash
   docker-compose down
   ```

### Option 2: Using Docker directly

1. **Build the Docker image:**
   ```bash
   cd q2t-automation
   docker build -t q2t-automation .
   ```

2. **Run the container:**
   ```bash
   docker run -d \
     -p 3002:3002 \
     -v $(pwd)/test-results:/app/q2t-automation/test-results \
     -v $(pwd)/test-results-runs:/app/q2t-automation/test-results-runs \
     -v $(pwd)/playwright-report:/app/q2t-automation/playwright-report \
     -v $(pwd)/playwright-report-runs:/app/q2t-automation/playwright-report-runs \
     -v $(pwd)/allure-results:/app/q2t-automation/allure-results \
     -v $(pwd)/logs:/app/q2t-automation/logs \
     -e MAX_ARCHIVED_REPORTS=10 \
     --name q2t-automation \
     q2t-automation
   ```

3. **Access the Dashboard:**
   - Open your browser and navigate to: `http://localhost:3002`

4. **View logs:**
   ```bash
   docker logs -f q2t-automation
   ```

5. **Stop the container:**
   ```bash
   docker stop q2t-automation
   docker rm q2t-automation
   ```

## Environment Variables

You can set environment variables in `docker-compose.yml` or pass them when running Docker:

```bash
docker run -d \
  -p 3002:3002 \
  -e ENV=staging \
  -e BASE_URL=https://staging.quest2travel.org \
  -e API_BASE_URL=https://staging.quest2travel.org \
  q2t-automation
```

## Volume Mounts

The following directories are mounted as volumes to persist data:

- `test-results/` - Default Playwright artifacts
- `test-results-runs/` - Per-run videos/traces (kept last `MAX_ARCHIVED_REPORTS`, default 10)
- `playwright-report/` - HTML reports + `archived/<testId>/` (HTML + `data/*.webm` + `raw-videos/`)
- `playwright-report-runs/` - Per-run HTML source before archive
- `allure-results/` - Allure test results
- `allure-report/` - Generated Allure reports
- `logs/` - Application and test logs

## Running Tests in Docker

### Via Dashboard

1. Access the dashboard at `http://localhost:3002`
2. Configure test parameters (environment, browser, test suite)
3. Click "Run Tests"
4. Monitor test execution in real-time

### Via Command Line

```bash
# Execute commands inside the container
docker exec -it q2t-automation npm test

# Run specific test suite
docker exec -it q2t-automation npm test tests/ui/hotel

# Run with specific environment
docker exec -it q2t-automation npm run test:staging
```

## Troubleshooting

### Container won't start

1. Check if port 3002 is already in use:
   ```bash
   lsof -i :3002
   ```

2. Check Docker logs:
   ```bash
   docker logs q2t-automation
   ```

### Tests fail in Docker

1. Verify environment variables are set correctly
2. Check network connectivity from container
3. Review test logs in `logs/` directory

### Permission issues

If you encounter permission issues with mounted volumes:

```bash
# Fix permissions (Linux/Mac)
sudo chown -R $USER:$USER test-results playwright-report allure-results logs
```

## Development Mode

For development with hot-reload:

```bash
docker-compose -f docker-compose.yml up
```

Then access the dashboard at `http://localhost:3002`

## Production Deployment

For production deployment, consider:

1. Using environment-specific Docker images
2. Setting up proper volume backups
3. Configuring log rotation
4. Setting resource limits in docker-compose.yml

## Additional Resources

- [Docker Documentation](https://docs.docker.com/)
- [Docker Compose Documentation](https://docs.docker.com/compose/)
- [Playwright Docker Guide](https://playwright.dev/docker)


