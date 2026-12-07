import { DataTypes, QueryInterface } from 'sequelize';

// Inject safe operations globally
const _safeAdd = async (q: any, t: string, c: string, o: any, ...args: any[]) => { try { await q.addColumn(t, c, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('duplicate column')) throw e; } };
const _safeRemove = async (q: any, t: string, c: string, ...args: any[]) => { try { await q.removeColumn(t, c, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.createTable(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('relation') && !e.message.includes('already')) throw e; } };
const _safeRename = async (q: any, t: string, o: string, n: string, ...args: any[]) => { try { await q.renameColumn(t, o, n, ...args); } catch(e: any) { console.log(e.message); } };


export async function up(queryInterface: QueryInterface): Promise<void> {
  console.log('Adding settings columns to StationOwnerUsers...');
  const columns = await queryInterface.describeTable('StationOwnerUsers');

  if (!columns['businessName']) {
    await _safeAdd(queryInterface, 'StationOwnerUsers', 'businessName', {
      type: DataTypes.STRING,
      allowNull: true,
    });
  }
  if (!columns['gstin']) {
    await _safeAdd(queryInterface, 'StationOwnerUsers', 'gstin', {
      type: DataTypes.STRING,
      allowNull: true,
    });
  }
  if (!columns['pan']) {
    await _safeAdd(queryInterface, 'StationOwnerUsers', 'pan', {
      type: DataTypes.STRING,
      allowNull: true,
    });
  }
  if (!columns['registeredAddress']) {
    await _safeAdd(queryInterface, 'StationOwnerUsers', 'registeredAddress', {
      type: DataTypes.STRING,
      allowNull: true,
    });
  }
  if (!columns['accountHolder']) {
    await _safeAdd(queryInterface, 'StationOwnerUsers', 'accountHolder', {
      type: DataTypes.STRING,
      allowNull: true,
    });
  }
  if (!columns['bankName']) {
    await _safeAdd(queryInterface, 'StationOwnerUsers', 'bankName', {
      type: DataTypes.STRING,
      allowNull: true,
    });
  }
  if (!columns['accountNumber']) {
    await _safeAdd(queryInterface, 'StationOwnerUsers', 'accountNumber', {
      type: DataTypes.STRING,
      allowNull: true,
    });
  }
  if (!columns['ifsc']) {
    await _safeAdd(queryInterface, 'StationOwnerUsers', 'ifsc', {
      type: DataTypes.STRING,
      allowNull: true,
    });
  }
  if (!columns['bookingEvents']) {
    await _safeAdd(queryInterface, 'StationOwnerUsers', 'bookingEvents', {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    });
  }
  if (!columns['chargingEvents']) {
    await _safeAdd(queryInterface, 'StationOwnerUsers', 'chargingEvents', {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    });
  }
  if (!columns['settlementUpdates']) {
    await _safeAdd(queryInterface, 'StationOwnerUsers', 'settlementUpdates', {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    });
  }
  if (!columns['chargerFaults']) {
    await _safeAdd(queryInterface, 'StationOwnerUsers', 'chargerFaults', {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    });
  }
  if (!columns['customerReviews']) {
    await _safeAdd(queryInterface, 'StationOwnerUsers', 'customerReviews', {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    });
  }

  console.log('StationOwnerUsers settings columns migration completed.');
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  const cols = [
    'businessName',
    'gstin',
    'pan',
    'registeredAddress',
    'accountHolder',
    'bankName',
    'accountNumber',
    'ifsc',
    'bookingEvents',
    'chargingEvents',
    'settlementUpdates',
    'chargerFaults',
    'customerReviews',
  ];
  for (const col of cols) {
    try {
      await _safeRemove(queryInterface, 'StationOwnerUsers', col);
    } catch (e) {
      /* ignore */
    }
  }
}
