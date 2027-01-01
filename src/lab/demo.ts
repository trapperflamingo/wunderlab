// Adds the demo records (demo-data.ts) to a lab that has none. Its settings and
// Recently deleted stay.
import { loadState } from '../data/load';
import { safeStorage } from '../data/persist-bridge';
import { SEEDED_KEY, StoreDB } from '../data/store';
import * as demo from './demo-data';

export async function seedDemoData(): Promise<void> {
  await Promise.all([
    StoreDB.bulkPut('strains', demo.demoStrains()),
    StoreDB.bulkPut('cultures', demo.demoCultures()),
    StoreDB.bulkPut('recipes', demo.demoRecipes()),
    StoreDB.bulkPut('inventory_items', demo.demoStock()),
    StoreDB.bulkPut('batches', demo.demoBatches()),
    StoreDB.bulkPut('harvests', demo.demoHarvests()),
    StoreDB.bulkPut('notes', demo.demoNotes()),
    StoreDB.bulkPut('photos', demo.demoPhotos()),
    StoreDB.bulkPut('tasks', demo.demoTasks()),
  ]);
  safeStorage.set(SEEDED_KEY, '1');
  await loadState();
}
