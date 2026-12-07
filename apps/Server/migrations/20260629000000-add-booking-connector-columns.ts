import { DataTypes, QueryInterface } from 'sequelize';

// Inject safe operations globally
const _safeAdd = async (q: any, t: string, c: string, o: any, ...args: any[]) => { try { await q.addColumn(t, c, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('duplicate column')) throw e; } };
const _safeRemove = async (q: any, t: string, c: string, ...args: any[]) => { try { await q.removeColumn(t, c, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.createTable(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('relation') && !e.message.includes('already')) throw e; } };
const _safeRename = async (q: any, t: string, o: string, n: string, ...args: any[]) => { try { await q.renameColumn(t, o, n, ...args); } catch(e: any) { console.log(e.message); } };


export default {
  up: async (queryInterface: QueryInterface) => {
    console.log('Adding missing columns to Bookings...');
    const columns = await queryInterface.describeTable('Bookings');

    if (!columns['connectorType']) await _safeAdd(queryInterface, 'Bookings', 'connectorType', { type: DataTypes.STRING, allowNull: true });
    if (!columns['vehicleId']) await _safeAdd(queryInterface, 'Bookings', 'vehicleId', { type: DataTypes.STRING, allowNull: true });
    if (!columns['limitAmount']) await _safeAdd(queryInterface, 'Bookings', 'limitAmount', { type: DataTypes.FLOAT, allowNull: true });
    if (!columns['limitKwh']) await _safeAdd(queryInterface, 'Bookings', 'limitKwh', { type: DataTypes.FLOAT, allowNull: true });
    if (!columns['bookingCode']) await _safeAdd(queryInterface, 'Bookings', 'bookingCode', { type: DataTypes.STRING, allowNull: true });
    if (!columns['energyCharge']) await _safeAdd(queryInterface, 'Bookings', 'energyCharge', { type: DataTypes.FLOAT, defaultValue: 0 });
    if (!columns['sessionCharge']) await _safeAdd(queryInterface, 'Bookings', 'sessionCharge', { type: DataTypes.FLOAT, defaultValue: 0 });
    if (!columns['convenienceFee']) await _safeAdd(queryInterface, 'Bookings', 'convenienceFee', { type: DataTypes.FLOAT, defaultValue: 0 });
    if (!columns['ratePerKwh']) await _safeAdd(queryInterface, 'Bookings', 'ratePerKwh', { type: DataTypes.FLOAT, defaultValue: 0 });
    if (!columns['reservedUntil']) await _safeAdd(queryInterface, 'Bookings', 'reservedUntil', { type: DataTypes.DATE, allowNull: true });
    if (!columns['currentCost']) await _safeAdd(queryInterface, 'Bookings', 'currentCost', { type: DataTypes.FLOAT, defaultValue: 0 });
    if (!columns['connectorName']) await _safeAdd(queryInterface, 'Bookings', 'connectorName', { type: DataTypes.STRING, allowNull: true });
    if (!columns['power']) await _safeAdd(queryInterface, 'Bookings', 'power', { type: DataTypes.FLOAT, allowNull: true });
    if (!columns['chargePercent']) await _safeAdd(queryInterface, 'Bookings', 'chargePercent', { type: DataTypes.INTEGER, defaultValue: 0 });
    if (!columns['isLive']) await _safeAdd(queryInterface, 'Bookings', 'isLive', { type: DataTypes.BOOLEAN, defaultValue: false });
    if (!columns['isPaused']) await _safeAdd(queryInterface, 'Bookings', 'isPaused', { type: DataTypes.BOOLEAN, defaultValue: false });
    if (!columns['initialBattery']) await _safeAdd(queryInterface, 'Bookings', 'initialBattery', { type: DataTypes.INTEGER, allowNull: true });
  },

  down: async (queryInterface: QueryInterface) => {}
};
