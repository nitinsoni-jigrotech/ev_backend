// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0

import { Column, DataType, Model, PrimaryKey, Table, AfterUpdate } from 'sequelize-typescript';
import { Charger } from './Charger.js';
import { ChargerRequest as StationOwnerChargerRequest } from './StationOwner/ChargerRequest.js';

// Teaching Mode Comparison (Express.js + MongoDB):
// In MongoDB, this would be:
// const ApprovalRequestSchema = new mongoose.Schema({
//   id: String,
//   title: String,
//   type: String,
//   details: Object
// });
// Here, we define a Sequelize class mapped to a PostgreSQL table.
// `DataType.JSONB` stores arbitrary JSON data, similar to how MongoDB stores documents.

export interface ApprovalRequestAttributes {
  id: string;
  title: string;
  type: string;
  submittedBy: string;
  city?: string;
  amount?: number;
  status: string;
  forwardedBy?: string;
  submittedOn: Date;
  details?: any;
  tenantId?: number;
}

@Table
export class ApprovalRequest extends Model<ApprovalRequestAttributes, ApprovalRequestAttributes> implements ApprovalRequestAttributes {
  static readonly MODEL_NAME: string = 'ApprovalRequest';

  @PrimaryKey
  @Column({
    type: DataType.STRING,
  })
  declare id: string;

  @Column(DataType.STRING)
  declare title: string;

  @Column(DataType.STRING)
  declare type: string;

  @Column(DataType.STRING)
  declare submittedBy: string;

  @Column(DataType.STRING)
  declare city?: string;

  @Column(DataType.DECIMAL)
  declare amount?: number;

  @Column(DataType.STRING)
  declare status: string;

  @Column(DataType.STRING)
  declare forwardedBy?: string;

  @Column(DataType.DATE)
  declare submittedOn: Date;

  @Column(DataType.JSONB)
  declare details?: any;

  @Column(DataType.INTEGER)
  declare tenantId?: number;

  @AfterUpdate
  static async handleApproval(instance: ApprovalRequest) {
    if (instance.type === 'NEW_CHARGER' && instance.details) {
      try {
        const payload = instance.details;
        const newStatus = instance.status ? instance.status.charAt(0).toUpperCase() + instance.status.slice(1).toLowerCase() : 'Pending';

        if (newStatus === 'Approved') {
          const newChargerId = payload.serialNumber || payload.chargerId || `CHG-${Math.floor(1000 + Math.random() * 9000)}`;
          
          let targetStationId = payload.stationId;
          if (!targetStationId || targetStationId === '1') {
            try {
              const { ChargingStation } = await import('./Location/ChargingStation.js');
              const ownerId = instance.submittedBy || payload.ownerId;
              const ownerStation = await ChargingStation.findOne({ where: { ownerId } });
              if (ownerStation) {
                targetStationId = ownerStation.id;
              } else {
                const firstStation = await ChargingStation.findOne();
                if (firstStation) targetStationId = firstStation.id;
              }
            } catch (stErr) {
              console.error('Station lookup error in approval:', stErr);
            }
          }

          // 1. Create the Charger record using data from the request
          await Charger.create({
            id: newChargerId,
            ocppId: newChargerId,
            stationId: targetStationId || '1',
            manufacturer: payload.manufacturer || 'Delta Electronics',
            model: payload.modelName || 'DC Fast Charger',
            serialNumber: payload.serialNumber || newChargerId,
            connectorType: payload.connectorType || 'CCS2',
            chargerType: payload.chargerType || 'DC Fast',
            power: payload.capacity ? parseFloat(payload.capacity) : 60,
            status: 'Online',
            installationDate: payload.installationDate || new Date().toISOString(),
          }).catch((cErr) => console.error('Charger.create error:', cErr));

          // 2. Create Connector guns so charger guns render in station owner panel
          const numGuns = Number(payload.numGuns || payload.numberOfGuns || 2);
          try {
            const { Connector } = await import('./Location/Connector.js');
            const { Evse } = await import('./Location/Evse.js');
            for (let g = 1; g <= numGuns; g++) {
              let [evse] = await Evse.findOrCreate({
                where: { ocppConnectionName: newChargerId, evseTypeId: g },
                defaults: { tenantId: 1, ocppConnectionName: newChargerId, evseTypeId: g, evseId: String(g), stationId: targetStationId }
              }).catch(() => [null]);

              await Connector.findOrCreate({
                where: { ocppConnectionName: newChargerId, connectorId: g },
                defaults: {
                  tenantId: 1,
                  connectorId: g,
                  evseTypeConnectorId: g,
                  evseId: evse ? evse.id : 1,
                  ocppConnectionName: newChargerId,
                  status: 'Available',
                  stationId: targetStationId || '1'
                }
              }).catch(() => null);
            }
          } catch (connErr) {
            console.error('Connector creation error:', connErr);
          }

          // 3. Update the original StationOwnerChargerRequest status to Approved
          if (payload.requestId) {
            await StationOwnerChargerRequest.update(
              { status: 'Approved' },
              { where: { id: payload.requestId } }
            );
          }
        } else if (newStatus === 'Rejected') {
          // Update the original StationOwnerChargerRequest status to Rejected
          if (payload.requestId) {
            await StationOwnerChargerRequest.update(
              { status: 'Rejected' },
              { where: { id: payload.requestId } }
            );
          }
        }
      } catch (error) {
        console.error('Error handling ApprovalRequest state change:', error);
      }
    }
  }
}
