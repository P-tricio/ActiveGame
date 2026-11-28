import { registerSW } from 'virtual:pwa-register';
import './style.css';
import { AppController } from './ui/appController';

registerSW({
  immediate: true,
  onOfflineReady() {
    const badge = document.getElementById('offline-badge');
    if (badge) badge.classList.remove('hidden');
  }
});

new AppController();
