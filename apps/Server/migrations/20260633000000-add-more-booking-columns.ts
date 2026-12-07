import { DataTypes, QueryInterface } from 'sequelize';

// Inject safe operations globally
const _safeAdd = async (q: any, t: string, c: string, o: any, ...args: any[]) => { try { await q.addColumn(t, c, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('duplicate column')) throw e; } };
const _safeRemove = async (q: any, t: string, c: string, ...args: any[]) => { try { await q.removeColumn(t, c, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.createTable(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('relation') && !e.message.includes('already')) throw e; } };
const _safeRename = async (q: any, t: string, o: string, n: string, ...args: any[]) => { try { await q.renameColumn(t, o, n, ...args); } catch(e: any) { console.log(e.message); } };


export default {
  up: async (queryInterface: QueryInterface) => {
    console.log('Adding more missing columns to Bookings...');
    const columns = await queryInterface.describeTable('Bookings');

    if (!columns['finalBattery']) await _safeAdd(queryInterface, 'Bookings', 'finalBattery', { type: DataTypes.INTEGER, allowNull: true });
    if (!columns['avgPower']) await _safeAdd(queryInterface, 'Bookings', 'avgPower', { type: DataTypes.FLOAT, allowNull: true });
    if (!columns['maxPower']) await _safeAdd(queryInterface, 'Bookings', 'maxPower', { type: DataTypes.FLOAT, allowNull: true });
    if (!columns['durationMinutes']) await _safeAdd(queryInterface, 'Bookings', 'durationMinutes', { type: DataTypes.INTEGER, allowNull: true });
    if (!columns['efficiency']) await _safeAdd(queryInterface, 'Bookings', 'efficiency', { type: DataTypes.INTEGER, allowNull: true });
    if (!columns['amountReserved']) await _safeAdd(queryInterface, 'Bookings', 'amountReserved', { type: DataTypes.FLOAT, defaultValue: 0 });
    if (!columns['actualAmount']) await _safeAdd(queryInterface, 'Bookings', 'actualAmount', { type: DataTypes.FLOAT, defaultValue: 0 });
    if (!columns['refundedAmount']) await _safeAdd(queryInterface, 'Bookings', 'refundedAmount', { type: DataTypes.FLOAT, defaultValue: 0 });
    if (!columns['gstAmount']) await _safeAdd(queryInterface, 'Bookings', 'gstAmount', { type: DataTypes.FLOAT, defaultValue: 0 });
    if (!columns['gstPercent']) await _safeAdd(queryInterface, 'Bookings', 'gstPercent', { type: DataTypes.INTEGER, defaultValue: 18 });
    if (!columns['paidFrom']) await _safeAdd(queryInterface, 'Bookings', 'paidFrom', { type: DataTypes.STRING, defaultValue: 'wallet' });
    if (!columns['paymentStatus']) await _safeAdd(queryInterface, 'Bookings', 'paymentStatus', { type: DataTypes.STRING, defaultValue: 'pending' });
    if (!columns['estimatedStayMinutes']) await _safeAdd(queryInterface, 'Bookings', 'estimatedStayMinutes', { type: DataTypes.INTEGER, allowNull: true });
    if (!columns['confirmedAt']) await _safeAdd(queryInterface, 'Bookings', 'confirmedAt', { type: DataTypes.DATE, allowNull: true });
    if (!columns['rating']) await _safeAdd(queryInterface, 'Bookings', 'rating', { type: DataTypes.INTEGER, allowNull: true });
  },

  down: async (queryInterface: QueryInterface) => {}
};
