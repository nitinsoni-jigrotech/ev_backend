import { Station } from '../../packages/core/src/dal/layers/sequelize/model/Station.js';
import { Charger } from '../../packages/core/src/dal/layers/sequelize/model/Charger.js';

async function checkChargers() {
  try {
    const stations = await Station.findAll();
    console.log(`Total Stations in DB: ${stations.length}`);
    for (const st of stations) {
      console.log(`Station: ${st.name} (owner: ${st.ownerId})`);
      const chargers = await Charger.findAll({ where: { stationId: st.id } });
      console.log(`  Chargers count in Charger table: ${chargers.length}`);
      chargers.forEach(ch => console.log(`    Charger ID: ${ch.id}, status: ${ch.status}`));
    }
  } catch (e) {
    console.log("Error:", e);
  } finally {
    process.exit(0);
  }
}
checkChargers();
