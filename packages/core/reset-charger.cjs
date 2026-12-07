const amqplib = require('amqplib');
const crypto = require('crypto');

async function resetCharger() {
  const connection = await amqplib.connect('amqp://localhost');
  const channel = await connection.createChannel();
  
  const payload = {
    origin: 'csms',
    eventGroup: 'tenant',
    action: 'Reset',
    context: {
      ocppConnectionName: 'CP004',
      correlationId: crypto.randomUUID(),
      tenantId: 1,
      timestamp: new Date().toISOString()
    },
    state: 1,
    protocol: 'ocpp1.6',
    payload: {
      type: 'Soft' // or 'Hard'
    }
  };

  channel.publish(
    'citrineos',
    '',
    Buffer.from(JSON.stringify(payload)),
    {
      contentType: 'application/json',
      contentEncoding: 'utf-8',
      headers: {
        action: payload.action,
        correlationId: payload.context.correlationId,
        eventGroup: payload.eventGroup,
        ocppConnectionName: payload.context.ocppConnectionName,
        origin: payload.origin,
        state: payload.state.toString(),
        tenantId: payload.context.tenantId.toString(),
        timestamp: payload.context.timestamp
      }
    }
  );

  console.log("Reset command sent to CP004!");
  setTimeout(() => {
    connection.close();
    process.exit(0);
  }, 1000);
}

resetCharger().catch(console.error);
