FROM node:20-bookworm-slim

ENV NODE_ENV=production \
    HEAVENZFIRE_AVATAR_BODY_BIND_HOST=0.0.0.0 \
    HEAVENZFIRE_AVATAR_BODY_TRUSTED_PROXY_ONLY=true \
    HEAVENZFIRE_AVATAR_BODY_PORT=8799 \
    HEAVENZFIRE_STATE_ROOT=/var/lib/heavenzfire

WORKDIR /app
COPY --chown=node:node UnifiedField /app/UnifiedField
COPY --chown=node:node companion_safety /app/companion_safety
RUN mkdir -p /var/lib/heavenzfire && chown -R node:node /var/lib/heavenzfire

USER node
EXPOSE 8799
CMD ["node", "UnifiedField/AvatarBody/avatar-body-server.cjs"]
