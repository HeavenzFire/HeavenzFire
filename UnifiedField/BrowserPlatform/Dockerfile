FROM mcr.microsoft.com/playwright:v1.61.0-noble
WORKDIR /opt/heavenzfire-browser
COPY package.json ./
RUN npm install --omit=dev --ignore-scripts=false
COPY security.cjs server.cjs mcp-transport.cjs ./
ENV NODE_ENV=production HF_BROWSER_MODE=online HF_BROWSER_HOST=0.0.0.0 HF_BROWSER_PORT=18889
EXPOSE 18889
USER pwuser
CMD ["node", "server.cjs"]
