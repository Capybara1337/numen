//! numen carrier.
//!
//! This is the whole program: it accepts any instruction and does nothing.
//! It reads no account, writes no account, holds no money and has no owner once its upgrade authority is removed.
//! A piece of a model is the instruction data of a call to this program, so the piece is stored in the
//! transaction itself, in Solana's ledger, signed by whoever paid for it. Nothing here can lose or change it.
#![no_std]

/// The loader hands over a pointer to the serialized accounts and instruction data. Returning 0 means success.
#[no_mangle]
pub extern "C" fn entrypoint(_input: *mut u8) -> u64 {
    0
}

#[cfg(target_os = "solana")]
#[panic_handler]
fn panic(_info: &core::panic::PanicInfo) -> ! {
    loop {}
}
