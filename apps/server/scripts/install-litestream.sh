#!/usr/bin/env bash
# Downloads the pinned Litestream release and checks its SHA-256 (research R2).
#
# Usage: install-litestream.sh [target]
#   target  where to put the binary (default: apps/server/.bin/litestream)
#
# Keep the version and checksums in step with the Dockerfile.
set -euo pipefail

readonly VERSION="0.5.20"
readonly SHA256_AMD64="4e1688865b0b3e064de9ca3c6b4145389c4835b05c416e584f034b9c3bf424f6"
readonly SHA256_ARM64="3d6161620c67fbaa040e17a3cc829216199ecb6b0e0773d77ea93b0c75230328"

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
target="${1:-${script_dir}/../.bin/litestream}"

if [[ "$(uname -s)" != "Linux" ]]; then
  echo "install-litestream: only Linux is supported; run the integration tests in Linux or WSL" >&2
  exit 1
fi

case "$(uname -m)" in
  x86_64 | amd64) arch="x86_64" sha256="${SHA256_AMD64}" ;;
  aarch64 | arm64) arch="arm64" sha256="${SHA256_ARM64}" ;;
  *)
    echo "install-litestream: unsupported architecture $(uname -m)" >&2
    exit 1
    ;;
esac

if [[ -x "${target}" ]] && "${target}" version 2>/dev/null | grep -qx "v\?${VERSION}"; then
  exit 0
fi

archive="litestream-${VERSION}-linux-${arch}.tar.gz"
tmp="$(mktemp -d)"
trap 'rm -rf "${tmp}"' EXIT

echo "install-litestream: downloading Litestream v${VERSION} (${arch})" >&2
curl -fsSL -o "${tmp}/${archive}" \
  "https://github.com/benbjohnson/litestream/releases/download/v${VERSION}/${archive}"
echo "${sha256}  ${tmp}/${archive}" | sha256sum --check --status || {
  echo "install-litestream: checksum mismatch for ${archive}" >&2
  exit 1
}
tar -xzf "${tmp}/${archive}" -C "${tmp}" litestream
mkdir -p "$(dirname "${target}")"
install -m 0755 "${tmp}/litestream" "${target}"
"${target}" version >&2
