import type { CreateView } from '../contracts';

/** The stage itself is a separate chunk: importing this file costs nothing. */
export const createView: CreateView = async (canvas, opts) => {
  const { Stage } = await import('./stage');
  return new Stage(canvas, opts?.quality ?? 'medium');
};
