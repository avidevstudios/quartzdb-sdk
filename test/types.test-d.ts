import { describe, expectTypeOf, it } from 'vitest';
import { Quartz } from '../src';
import type { BulkUpdateResult, DeleteResult } from '../src';

interface Task {
  id: number;
  title: string;
  done: boolean;
}

const db = new Quartz({ baseUrl: 'http://localhost:3000', projectId: 1, apiKey: 'sk_live_x' });

describe('update and delete result types', () => {
  it('update by id resolves to the row', () => {
    expectTypeOf(db.from<Task>('tasks').where({ id: 1 }).update({ done: true })).resolves.toEqualTypeOf<Task>();
  });

  it('any other filter resolves to the count', () => {
    expectTypeOf(db.from<Task>('tasks').where({ done: true }).update({ done: false })).resolves.toEqualTypeOf<BulkUpdateResult>();
    expectTypeOf(db.from<Task>('tasks').where({ id: 1, done: true }).update({})).resolves.toEqualTypeOf<BulkUpdateResult>();
    expectTypeOf(db.from<Task>('tasks').where({ id: [1, 2] }).update({})).resolves.toEqualTypeOf<BulkUpdateResult>();
    expectTypeOf(db.from<Task>('tasks').where({ id: 1 }).where({ done: true }).update({})).resolves.toEqualTypeOf<BulkUpdateResult>();
  });

  it('delete always resolves to { ok, deleted }', () => {
    expectTypeOf(db.from<Task>('tasks').where({ id: 1 }).delete()).resolves.toEqualTypeOf<DeleteResult>();
    expectTypeOf(db.from<Task>('tasks').where({ done: true }).delete()).resolves.toEqualTypeOf<DeleteResult>();
  });

  it('select chains keep the filter type', () => {
    expectTypeOf(db.from<Task>('tasks').select('id').where({ id: 3 }).limit(1).update({ title: 'x' })).resolves.toEqualTypeOf<Task>();
  });
});
