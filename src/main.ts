import './style.css';
import { ShrineApp } from './scene/ShrineApp';

function bootstrap(): void {
  const canvas = document.getElementById('scene-canvas') as HTMLCanvasElement | null;
  const overlay = document.getElementById('loading-overlay');
  const progressBar = document.getElementById('loading-bar-fill');

  if (!canvas) {
    throw new Error('Scene canvas element not found');
  }

  requestAnimationFrame(() => {
    void ShrineApp.create(canvas, (pct) => {
      if (progressBar) {
        progressBar.style.width = `${pct}%`;
      }
    })
      .then(() => {
        if (overlay) {
          setTimeout(() => overlay.classList.add('fade-out'), 180);
        }
      })
      .catch((err) => {
        console.error('Failed to initialize PlayCanvas scene:', err);
        const sub = overlay?.querySelector('.loading-sub');
        if (sub) {
          sub.textContent = `Graphics initialization error: ${
            err instanceof Error ? err.message : String(err)
          }`;
        }
      });
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap);
} else {
  bootstrap();
}
