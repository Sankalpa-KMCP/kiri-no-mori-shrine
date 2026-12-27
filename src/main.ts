import './style.css';
import { ShrineSceneManager } from './scene/SceneManager';

function bootstrap(): void {
  const canvas = document.getElementById('scene-canvas') as HTMLCanvasElement | null;
  const overlay = document.getElementById('loading-overlay');
  const progressBar = document.getElementById('loading-bar-fill');

  if (!canvas) {
    throw new Error('Scene canvas element not found');
  }

  // Defer one frame so the loading veil paints smoothly before procedural texture generation
  requestAnimationFrame(() => {
    try {
      new ShrineSceneManager(canvas, (pct) => {
        if (progressBar) {
          progressBar.style.width = `${pct}%`;
        }
      });

      if (overlay) {
        setTimeout(() => {
          overlay.classList.add('fade-out');
        }, 200);
      }
    } catch (err) {
      console.error('Failed to initialize 3D scene:', err);
      const sub = overlay?.querySelector('.loading-sub');
      if (sub) {
        sub.textContent = `WebGL initialization error: ${
          err instanceof Error ? err.message : String(err)
        }`;
      }
    }
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap);
} else {
  bootstrap();
}
