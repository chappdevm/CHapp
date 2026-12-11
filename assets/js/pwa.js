/* ==========================================================================
   CH Aluminios ERP -- PWA: registro del service worker e indicador de conexión
   El indicador es discreto: solo aparece cuando no hay conexión.
   ========================================================================== */
'use strict';

(function setupPwa() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  function ensureConnectionChip() {
    let chip = document.getElementById('connectionStatusChip');
    if (chip) return chip;
    chip = document.createElement('div');
    chip.id = 'connectionStatusChip';
    chip.setAttribute('role', 'status');
    chip.setAttribute('aria-live', 'polite');
    chip.style.cssText = [
      'position:fixed', 'left:12px', 'bottom:12px', 'z-index:9999', 'display:none',
      'padding:8px 14px', 'min-height:36px', 'align-items:center', 'border-radius:999px',
      'background:#7c2d12', 'color:#fff', 'font-size:0.85rem', 'font-weight:600',
      'box-shadow:0 2px 8px rgba(0,0,0,0.35)'
    ].join(';');
    chip.textContent = 'Sin conexión: las acciones de dinero e inventario requieren internet.';
    document.body.appendChild(chip);
    return chip;
  }

  function refreshConnectionChip() {
    const chip = ensureConnectionChip();
    chip.style.display = navigator.onLine === false ? 'inline-flex' : 'none';
  }

  window.addEventListener('online', refreshConnectionChip);
  window.addEventListener('offline', refreshConnectionChip);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', refreshConnectionChip);
  } else {
    refreshConnectionChip();
  }

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    });
  }
})();
