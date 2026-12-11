#!/bin/sh
set -eu

destination=${1:?Pass the destination directory for Apache Jena.}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
archive="$work/jena.tar.gz"
release=apache-jena-6.3.0.tar.gz
checksum=828ac4bc3b377eacbadd888de5558039688a28eb5357fc741c2eb833582447f53455f75857bd1c832114c9d58beb671d581bad84ea5f0f31d3aff74fe805f0ce

curl --fail --silent --show-error --location "https://downloads.apache.org/jena/binaries/$release" -o "$archive" ||
  curl --fail --silent --show-error --location "https://archive.apache.org/dist/jena/binaries/$release" -o "$archive"
printf '%s  %s\n' "$checksum" "$archive" | sha512sum -c -
mkdir -p "$destination"
tar -xzf "$archive" --strip-components=1 -C "$destination"
