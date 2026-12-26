FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 CREATOR_STUDIO_DATA=/data
WORKDIR /app
COPY creator_studio ./creator_studio
RUN useradd --system --uid 10001 studio && mkdir -p /data && chown -R studio:studio /data /app
USER studio
EXPOSE 8765
CMD ["python", "-m", "creator_studio.cli", "--data-dir", "/data", "serve"]
