#!/usr/bin/env bash
# Dorong isi branch hf-space ke sebuah Hugging Face Space.
# Pakai: ./scripts/push-space.sh <user> <nama-space>
# Prasyarat: sudah `huggingface-cli login` atau isi HF token saat diminta.
set -euo pipefail

USER_SLUG="${1:?usage: push-space.sh <user> <nama-space>}"
SPACE_SLUG="${2:?usage: push-space.sh <user> <nama-space>}"
SPACE_URL="https://huggingface.co/spaces/${USER_SLUG}/${SPACE_SLUG}"

echo "==> clone sementara branch hf-space"
TMP="$(mktemp -d)"
git clone --quiet --branch hf-space --single-branch \
  https://github.com/zhabyanrafnannq/exam-topic-forecaster.git "$TMP"
cd "$TMP"

echo "==> push ke ${SPACE_URL}"
git remote add space "$SPACE_URL"
git push space hf-space:main

echo "==> selesai. API: https://${USER_SLUG}-$(echo "$SPACE_SLUG" | tr '[:upper:]_' '[:lower:]-').hf.space"
echo "    Cek status build di ${SPACE_URL}"
rm -rf "$TMP"
