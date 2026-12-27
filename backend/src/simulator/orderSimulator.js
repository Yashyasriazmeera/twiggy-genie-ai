import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { getDb, withTransaction } from '../database/db.js';
import { config } from '../config/env.js';
import { ORDER_NEXT_STATUS } from '../guardrails/index.js';

export const orderEvents = new EventEmitter();
orderEvents.setMaxListeners(100);

const STATUS_NOTES = {
  ACCEPTED: 'Restaurant accepted your order.',
  PREPARING: 'Chef is preparing your fresh meal.',
  OUT_FOR_DELIVERY: 'Delivery partner picked up your order and is on the way.',
  DELIVERED: 'Order delivered. Enjoy your meal!',
};

let simulatorTimer = null;

export function advanceOrderStatuses(db = getDb()) {
  const activeOrders = db
    .prepare(`
      SELECT id, user_id, status
      FROM orders
      WHERE status IN ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY')
    `)
    .all();

  const updates = [];

  for (const order of activeOrders) {
    const nextStatus = ORDER_NEXT_STATUS[order.status];
    if (!nextStatus) continue;

    withTransaction((tx) => {
      tx.prepare(`UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(
        nextStatus,
        order.id
      );
      tx.prepare(`
        INSERT INTO order_status_history (id, order_id, status, note)
        VALUES (?, ?, ?, ?)
      `).run(`osh_${crypto.randomUUID()}`, order.id, nextStatus, STATUS_NOTES[nextStatus] || '');
    }, db);

    const payload = {
      order_id: order.id,
      user_id: order.user_id,
      previous_status: order.status,
      status: nextStatus,
      note: STATUS_NOTES[nextStatus] || '',
      timestamp: new Date().toISOString(),
    };
    updates.push(payload);
    orderEvents.emit(`order:${order.id}`, payload);
    orderEvents.emit(`user:${order.user_id}`, payload);
  }

  return updates;
}

export function startOrderSimulator(intervalMs = config.orderSimulatorIntervalMs) {
  if (!config.orderSimulatorEnabled) return null;
  if (simulatorTimer) return simulatorTimer;
  simulatorTimer = setInterval(() => {
    try {
      advanceOrderStatuses();
    } catch (err) {
      console.error('[OrderSimulator] error:', err.message);
    }
  }, Math.max(3000, intervalMs));
  simulatorTimer.unref?.();
  return simulatorTimer;
}

export function stopOrderSimulator() {
  if (simulatorTimer) {
    clearInterval(simulatorTimer);
    simulatorTimer = null;
  }
}
