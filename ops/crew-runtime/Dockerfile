# Atlas CrewAI runtime (ATLAS-INTEL-001), Stage B: an isolated image, not wired into the worker yet.
# python:3.13-slim is multi-arch (AMD Micro x86 and Ampere ARM64). Non-root, no ports, no keys baked in.
FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 \
    CREWAI_DISABLE_TELEMETRY=true CREWAI_DISABLE_TRACKING=true OTEL_SDK_DISABLED=true CREWAI_TRACING_ENABLED=false
WORKDIR /app
COPY ops/crew-runtime/requirements.txt ./
RUN pip install --no-compile -r requirements.txt && useradd --uid 10001 --create-home crew
COPY ops/crew-runtime/atlas_crew ./atlas_crew
COPY ops/crew-runtime/tests ./tests
COPY ops/crew-runtime/fixtures ./fixtures
USER crew
# Shadow run by default: scripted answers, no network, no model.
ENTRYPOINT ["python", "-m", "atlas_crew.runner"]
CMD ["--shadow", "--profile", "fixtures/leila-profile.json"]
