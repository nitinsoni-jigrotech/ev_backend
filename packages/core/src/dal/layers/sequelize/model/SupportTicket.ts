// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';
import { Op } from 'sequelize';

@Table({
  defaultScope: {
    where: {
      status: {
        [Op.or]: [
          { [Op.ne]: 'Deleted' },
          { [Op.eq]: null }
        ]
      }
    }
  }
})
export class SupportTicket extends Model {
  @PrimaryKey
  @Column(DataType.STRING)
  declare id: string;

  @Column(DataType.STRING)
  declare userId: string;

  // Auto-derived summary (Issue Category - Sub Category) used for admin list display.
  @Column(DataType.STRING)
  declare subject?: string;

  // ── "Raise a Ticket" form fields ──────────────────────────────────────────
  @Column(DataType.STRING)
  declare category?: string; // "Issue Category" dropdown e.g. 'Payment Issue'

  @Column(DataType.STRING)
  declare subCategory?: string; // "Sub Category" dropdown e.g. 'Refund not received'

  @Column(DataType.STRING)
  declare stationId?: string; // "Location/Station" dropdown -> Station.id

  @Column(DataType.STRING)
  declare chargerId?: string; // "Charger (Optional)" dropdown -> Charger.id

  @Column(DataType.STRING)
  declare transactionId?: string; // "Transaction Id (Optional)"

  @Column(DataType.TEXT)
  declare description?: string; // "Description" free-text

  @Column(DataType.TEXT)
  declare attachment?: string; // "Attachment (Optional)" screenshot/invoice URL or path

  // ── Preferred Contact Method ────────────────────────────────────────────
  @Column(DataType.STRING)
  declare contactEmail?: string;

  @Column(DataType.STRING)
  declare contactPhone?: string;

  // ── Workflow / conversation ───────────────────────────────────────────────
  @Column({ type: DataType.STRING, defaultValue: 'open' })
  declare status: string; // open | in_progress | closed

  @Column({ type: DataType.STRING, defaultValue: 'medium' })
  declare priority: string; // low | medium | high

  @Column(DataType.STRING)
  declare assignedTo?: string; // technician userId

  @Column({ type: DataType.JSONB, defaultValue: [] })
  declare messages: object[]; // [{sender, text, timestamp}]

  @Column(DataType.STRING)
  declare tenantId?: string;

  @Column(DataType.STRING)
  declare adminId?: string;
}
