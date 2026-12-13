import { simulateStructure } from './simulation.js';

self.addEventListener('message', (event) => {
  try {
    self.postMessage({ result: simulateStructure(event.data) });
  } catch (error) {
    self.postMessage({ error: error.message });
  }
});
