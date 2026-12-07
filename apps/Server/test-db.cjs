const { Sequelize } = require('sequelize');

const sequelize = new Sequelize({
  dialect: 'sqlite',
  storage: '../../citrineos.sqlite'
});

async function run() {
  try {
    const [results] = await sequelize.query("SELECT * FROM Stations");
    console.log("Stations:", results);
    const [favs] = await sequelize.query("SELECT * FROM Favourites");
    console.log("Favourites:", favs);
  } catch(e) {
    console.error(e);
  }
}
run();
