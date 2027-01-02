"""Shared Windows mutex for all HeavenzFire Blender scene clients."""
from __future__ import annotations
import ctypes
from contextlib import contextmanager

MUTEX_NAME = r"Local\HeavenzFire.Blender.Scene.10424"
WAIT_OBJECT_0 = 0x00000000
WAIT_ABANDONED = 0x00000080
INFINITE = 0xFFFFFFFF

@contextmanager
def scene_lock(timeout_ms: int = INFINITE):
    """Serialize scene edits across Muse/GPT processes; OS releases on crash."""
    if __import__('os').name != 'nt':
        raise RuntimeError('This shared scene lock is configured for the Windows Blender workstation')
    kernel32 = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel32.CreateMutexW.restype = ctypes.c_void_p
    kernel32.CreateMutexW.argtypes = [ctypes.c_void_p, ctypes.c_bool, ctypes.c_wchar_p]
    kernel32.WaitForSingleObject.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
    kernel32.WaitForSingleObject.restype = ctypes.c_uint32
    kernel32.ReleaseMutex.argtypes = [ctypes.c_void_p]
    kernel32.CloseHandle.argtypes = [ctypes.c_void_p]
    handle = kernel32.CreateMutexW(None, False, MUTEX_NAME)
    if not handle:
        raise ctypes.WinError(ctypes.get_last_error())
    acquired = False
    try:
        result = kernel32.WaitForSingleObject(handle, timeout_ms)
        if result not in (WAIT_OBJECT_0, WAIT_ABANDONED):
            raise TimeoutError(f'Blender scene lock unavailable; wait result=0x{result:08X}')
        acquired = True
        yield {'mutex': MUTEX_NAME, 'abandoned_recovered': result == WAIT_ABANDONED}
    finally:
        if acquired:
            kernel32.ReleaseMutex(handle)
        kernel32.CloseHandle(handle)