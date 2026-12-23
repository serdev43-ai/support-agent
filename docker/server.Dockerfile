# The embedding model is part of the image, so the search needs no key and no internet.
FROM scratch AS model
ARG MODEL=https://huggingface.co/Xenova/multilingual-e5-small/resolve/761b726dd34fb83930e26aab4e9ac3899aa1fa78
ADD --chmod=755 --checksum=sha256:0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39 ${MODEL}/tokenizer.json /
ADD --chmod=755 --checksum=sha256:a1d6bc8734a6f635dc158508bef000f8e2e5a759c7d92f984b2c86e5ff53425b ${MODEL}/tokenizer_config.json /
ADD --chmod=755 --checksum=sha256:f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193 ${MODEL}/onnx/model_quantized.onnx /onnx/

FROM node:24-slim AS base
# ORT_DISABLE_TELEMETRY: the library of the embedding model must not report anything outside.
ENV ONNXRUNTIME_NODE_INSTALL=skip ORT_DISABLE_TELEMETRY=1 NODE_ENV=production
WORKDIR /app
COPY server/package.json server/package-lock.json ./
# The package carries libraries for every system, only Linux is needed.
RUN npm ci --omit=dev --no-audit --no-fund \
    && rm -rf node_modules/onnxruntime-node/bin/napi-v6/darwin node_modules/onnxruntime-node/bin/napi-v6/win32 \
    && npm cache clean --force
COPY --from=model / /model
COPY kb/ /kb/

# Linter, tests and evaluation.
FROM base AS test
RUN npm ci --include=dev --no-audit --no-fund && npm cache clean --force
COPY server/ ./

FROM base AS runtime
COPY server/src ./src
USER node
CMD ["node", "src/server.ts"]
