//! Pure C-ABI WebAssembly wrapper for DennoKiju-Type0.
//! Loaded directly via WebAssembly.instantiate in kijuBridgeWorker.js.

use kiju_core::UsiEngine;
use std::alloc::{alloc, dealloc, Layout};
use std::slice;

pub struct WasmEngineHandle {
    engine: UsiEngine,
    output_buf: Vec<u8>,
}

#[no_mangle]
pub extern "C" fn kiju_alloc(len: usize) -> *mut u8 {
    if len == 0 {
        return std::ptr::null_mut();
    }
    let layout = Layout::from_size_align(len, 1).expect("valid layout");
    unsafe { alloc(layout) }
}

#[no_mangle]
pub extern "C" fn kiju_dealloc(ptr: *mut u8, len: usize) {
    if ptr.is_null() || len == 0 {
        return;
    }
    let layout = Layout::from_size_align(len, 1).expect("valid layout");
    unsafe { dealloc(ptr, layout) }
}

#[no_mangle]
pub extern "C" fn kiju_create() -> *mut WasmEngineHandle {
    let handle = Box::new(WasmEngineHandle {
        engine: UsiEngine::new(),
        output_buf: Vec::new(),
    });
    Box::into_raw(handle)
}

#[no_mangle]
pub extern "C" fn kiju_destroy(handle: *mut WasmEngineHandle) {
    if !handle.is_null() {
        unsafe {
            drop(Box::from_raw(handle));
        }
    }
}

#[no_mangle]
pub extern "C" fn kiju_command(
    handle: *mut WasmEngineHandle,
    ptr: *const u8,
    len: usize,
    now_ms: f64,
) {
    if handle.is_null() || ptr.is_null() {
        return;
    }
    let h = unsafe { &mut *handle };
    let bytes = unsafe { slice::from_raw_parts(ptr, len) };
    if let Ok(cmd) = std::str::from_utf8(bytes) {
        h.engine.handle_command(cmd, now_ms.max(0.0) as u64);
        flush_output(h);
    }
}

#[no_mangle]
pub extern "C" fn kiju_step(
    handle: *mut WasmEngineHandle,
    max_nodes: u32,
    now_ms: f64,
) -> u32 {
    if handle.is_null() {
        return 0;
    }
    let h = unsafe { &mut *handle };
    let still_searching = h.engine.step(max_nodes as u64, now_ms.max(0.0) as u64);
    flush_output(h);
    if still_searching {
        1
    } else {
        0
    }
}

#[no_mangle]
pub extern "C" fn kiju_output_ptr(handle: *const WasmEngineHandle) -> *const u8 {
    if handle.is_null() {
        return std::ptr::null();
    }
    let h = unsafe { &*handle };
    h.output_buf.as_ptr()
}

#[no_mangle]
pub extern "C" fn kiju_output_len(handle: *const WasmEngineHandle) -> usize {
    if handle.is_null() {
        return 0;
    }
    let h = unsafe { &*handle };
    h.output_buf.len()
}

#[no_mangle]
pub extern "C" fn kiju_load_profile_json(
    handle: *mut WasmEngineHandle,
    ptr: *const u8,
    len: usize,
) -> u32 {
    if handle.is_null() || ptr.is_null() {
        return 0;
    }
    let h = unsafe { &mut *handle };
    let bytes = unsafe { slice::from_raw_parts(ptr, len) };
    match std::str::from_utf8(bytes) {
        Ok(json_str) => match h.engine.load_profile_json(json_str) {
            Ok(_) => 1,
            Err(_) => 0,
        },
        Err(_) => 0,
    }
}

#[no_mangle]
pub extern "C" fn kiju_load_book_data(
    handle: *mut WasmEngineHandle,
    ptr: *const u8,
    len: usize,
) -> u32 {
    if handle.is_null() || ptr.is_null() {
        return 0;
    }
    let h = unsafe { &mut *handle };
    let bytes = unsafe { slice::from_raw_parts(ptr, len) };
    match std::str::from_utf8(bytes) {
        Ok(book_str) => h.engine.load_book_data(book_str) as u32,
        Err(_) => 0,
    }
}

#[no_mangle]
pub extern "C" fn kiju_load_nnue_bytes(
    handle: *mut WasmEngineHandle,
    ptr: *const u8,
    len: usize,
) -> u32 {
    if handle.is_null() || ptr.is_null() {
        return 0;
    }
    let h = unsafe { &mut *handle };
    let bytes = unsafe { slice::from_raw_parts(ptr, len) };
    match h.engine.load_nnue_bytes(bytes) {
        Ok(()) => 1,
        Err(_) => 0,
    }
}

#[no_mangle]
pub extern "C" fn kiju_reset_nnue_default(handle: *mut WasmEngineHandle) {
    if !handle.is_null() {
        unsafe {
            (*handle).engine.reset_nnue_default();
        }
    }
}

#[no_mangle]
pub extern "C" fn kiju_train_on_game(
    handle: *mut WasmEngineHandle,
    sfen_ptr: *const u8,
    sfen_len: usize,
    moves_ptr: *const u8,
    moves_len: usize,
    outcome_black: f32,
    lr: f32,
) -> u32 {
    if handle.is_null() {
        return 0;
    }
    let h = unsafe { &mut *handle };
    let sfen = if sfen_ptr.is_null() || sfen_len == 0 {
        "startpos"
    } else {
        let bytes = unsafe { slice::from_raw_parts(sfen_ptr, sfen_len) };
        std::str::from_utf8(bytes).unwrap_or("startpos")
    };
    let moves = if moves_ptr.is_null() || moves_len == 0 {
        ""
    } else {
        let bytes = unsafe { slice::from_raw_parts(moves_ptr, moves_len) };
        std::str::from_utf8(bytes).unwrap_or("")
    };
    h.engine.train_on_game(sfen, moves, outcome_black, lr) as u32
}

#[no_mangle]
pub extern "C" fn kiju_export_nnue(handle: *mut WasmEngineHandle) -> usize {
    if handle.is_null() {
        return 0;
    }
    let h = unsafe { &mut *handle };
    h.output_buf = h.engine.export_nnue_bytes();
    h.output_buf.len()
}

#[no_mangle]
pub extern "C" fn kiju_train_on_kifu_batch(
    handle: *mut WasmEngineHandle,
    tsv_ptr: *const u8,
    tsv_len: usize,
    base_lr: f32,
    endgame_boost: f32,
    reset_to_default: u32,
) -> u32 {
    if handle.is_null() || tsv_ptr.is_null() || tsv_len == 0 {
        return 0;
    }
    let h = unsafe { &mut *handle };
    let bytes = unsafe { slice::from_raw_parts(tsv_ptr, tsv_len) };
    let Ok(tsv) = std::str::from_utf8(bytes) else {
        return 0;
    };
    let (_games, positions) =
        h.engine
            .train_on_kifu_batch(tsv, base_lr, endgame_boost, reset_to_default != 0);
    positions as u32
}

fn flush_output(h: &mut WasmEngineHandle) {
    h.output_buf.clear();
    let lines = h.engine.drain_output();
    for line in lines {
        h.output_buf.extend_from_slice(line.as_bytes());
        h.output_buf.push(b'\n');
    }
}
