# PocketBase — backend API + lưu trữ cho Định Giá Đất
# Pin phiên bản để build lặp lại được. Đổi bằng: --build-arg PB_VERSION=x.y.z
FROM alpine:3.20

ARG PB_VERSION=0.23.12
ARG TARGETARCH=amd64

RUN apk add --no-cache ca-certificates curl unzip tzdata \
 && case "${TARGETARCH}" in \
      amd64) PB_ARCH=amd64 ;; \
      arm64) PB_ARCH=arm64 ;; \
      *) echo "unsupported arch ${TARGETARCH}" && exit 1 ;; \
    esac \
 && curl -fsSL -o /tmp/pb.zip \
      "https://github.com/pocketbase/pocketbase/releases/download/v${PB_VERSION}/pocketbase_${PB_VERSION}_linux_${PB_ARCH}.zip" \
 && unzip /tmp/pb.zip -d /pb \
 && rm /tmp/pb.zip \
 && chmod +x /pb/pocketbase

ENV TZ=Asia/Ho_Chi_Minh

WORKDIR /pb
RUN mkdir -p /pb/pb_data /pb/pb_public /pb/pb_hooks

EXPOSE 8090

# --dir trỏ vào volume; --http 0.0.0.0 để nginx/container khác gọi được
CMD ["/pb/pocketbase", "serve", "--http=0.0.0.0:8090", "--dir=/pb/pb_data", "--publicDir=/pb/pb_public", "--hooksDir=/pb/pb_hooks"]
