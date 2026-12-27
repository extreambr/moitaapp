#!/bin/sh
# Gera ../detector.wasm. Precisa de clang e lld com suporte a wasm32.
cd "$(dirname "$0")" && clang --target=wasm32 -O3 -mbulk-memory -nostdlib -ffreestanding -fno-builtin-malloc -fno-builtin-calloc -isystem inclui -Wall -Wno-misleading-indentation detector.c base.c -o ../detector.wasm \
  -Wl,--no-entry -Wl,-z,stack-size=1048576 -Wl,--export=malloc -Wl,--export=free -Wl,--export=det_balao -Wl,--export=det_todos -Wl,--export=det_quadros -Wl,--strip-all
