import { DataTypes, QueryInterface } from 'sequelize';

// Inject safe operations globally
const _safeAdd = async (q: any, t: string, c: string, o: any, ...args: any[]) => { try { await q.addColumn(t, c, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('duplicate column')) throw e; } };
const _safeRemove = async (q: any, t: string, c: string, ...args: any[]) => { try { await q.removeColumn(t, c, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.createTable(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('relation') && !e.message.includes('already')) throw e; } };
const _safeRename = async (q: any, t: string, o: string, n: string, ...args: any[]) => { try { await q.renameColumn(t, o, n, ...args); } catch(e: any) { console.log(e.message); } };


export default {
  up: async (queryInterface: QueryInterface) => {
    console.log('Adding limitAmount and limitKwh columns to Bookings...');
    const columns = await queryInterface.describeTable('Bookings');

    if (!columns['limitAmount']) {
      await _safeAdd(queryInterface, 'Bookings', 'limitAmount', {
        type: DataTypes.FLOAT,
        allowNull: true,
      });
      console.log('  Added "limitAmount" column to Bookings.');
    }

    if (!columns['limitKwh']) {
      await _safeAdd(queryInterface, 'Bookings', 'limitKwh', {
        type: DataTypes.FLOAT,
        allowNull: true,
      });
      console.log('  Added "limitKwh" column to Bookings.');
    }
  },

  down: async (queryInterface: QueryInterface) => {
    await _safeRemove(queryInterface, 'Bookings', 'limitAmount');
    await _safeRemove(queryInterface, 'Bookings', 'limitKwh');
  },
};
