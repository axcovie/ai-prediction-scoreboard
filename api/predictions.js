import { board } from '../lib/board.js';
import { json, fail } from '../lib/http.js';

// Public: the board with any approved verdicts and new rows merged in.
export async function GET() {
  try {
    return json(await board(), 200, { 'Cache-Control': 's-maxage=300, stale-while-revalidate=3600' });
  } catch (e) {
    return fail(e);
  }
}
