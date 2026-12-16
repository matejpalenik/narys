function queue(service: string) {
  return service;
}

export function dispatch(service: string, paid: boolean) {
  switch (service) {
    case 'air':
    case 'express':
      queue('priority');
      break;
    case 'pickup':
      return 'collect';
    default:
      throw new Error('Unsupported service');
  }
  if (paid) return 'sent';
  return 'waiting';
}

export function reschedule(delay: number) {
  if (delay < 0) return 'expired';
  for (let attempt = 0; attempt < delay; attempt++) queue('retry');
  return 'queued';
}
