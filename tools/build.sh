#!/usr/bin/env bash
# Builds dist/SkyblockEconomy_v<version>.mcaddon (double-click it to import into Minecraft).
# The version comes from the behaviour pack manifest - bump it in BOTH manifests
# (header + module + dependency versions) before every new release.
set -e
cd "$(dirname "$0")/.."
VERSION=$(python3 -c "import json;print('.'.join(map(str,json.load(open('packs/SkyblockEconomy_BP/manifest.json'))['header']['version'])))")
OUT="SkyblockEconomy_v${VERSION}.mcaddon"
rm -rf dist && mkdir -p dist/tmp
(cd packs/SkyblockEconomy_BP && zip -qr "../../dist/tmp/SkyblockEconomy_BP_v${VERSION}.mcpack" .)
(cd packs/SkyblockEconomy_RP && zip -qr "../../dist/tmp/SkyblockEconomy_RP_v${VERSION}.mcpack" .)
(cd dist/tmp && zip -q "../${OUT}" *.mcpack)
rm -rf dist/tmp
echo "Built dist/${OUT}"

# Standalone Stackable Mobs & Spawners pack (doesn't need the economy packs)
STK_VERSION=$(python3 -c "import json;print('.'.join(map(str,json.load(open('packs/StackableMobs_BP/manifest.json'))['header']['version'])))")
(cd packs/StackableMobs_BP && zip -qr "../../dist/StackableMobs_v${STK_VERSION}.mcpack" .)
echo "Built dist/StackableMobs_v${STK_VERSION}.mcpack"
