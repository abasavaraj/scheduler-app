type Level = 'info' | 'warn' | 'error';

function log(
  level: Level,
  message: string,
  fields?: Record<string, unknown>
): void {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    message,
    ...fields,
  };
  const line = JSON.stringify(entry);
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export const logger = {
  info:  (msg: string, fields?: Record<string, unknown>) => log('info',  msg, fields),
  warn:  (msg: string, fields?: Record<string, unknown>) => log('warn',  msg, fields),
  error: (msg: string, fields?: Record<string, unknown>) => log('error', msg, fields),
};
