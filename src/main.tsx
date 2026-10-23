import React from 'react';
import ReactDOM from 'react-dom/client';
import { GameWorldCanvas } from './components/GameWorld';
import { generateSampleEntities } from './components/GameWorld';

const sampleData = generateSampleEntities();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <GameWorldCanvas
      units={sampleData.units}
      buildings={sampleData.buildings}
      resources={sampleData.resources}
      cameraPosition={[40, 50, 40]}
    />
  </React.StrictMode>,
);
