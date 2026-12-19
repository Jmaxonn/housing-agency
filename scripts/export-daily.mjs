import { exportDaily } from '../src/index.mjs';

const [filename = 'data/housing-agency.sqlite3', directory = 'exports', day] = process.argv.slice(2);
try {
  console.log(exportDaily(filename, directory, day));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
