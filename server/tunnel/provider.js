// Only the provider's tunnel event assigns an origin. Request logs cannot change it.
export function assignedOrigin(line) {
  if (!line.startsWith('{') || line.length > 8192) return null;
  try {
    const event = JSON.parse(line);
    if (event?.event !== 'tunnel' || !/^([a-z0-9-]{1,63})$/.test(event.subdomain)) return null;
    const url = 'https://' + event.subdomain + '.tunnl.gg';
    return event.url === url ? url : null;
  } catch {
    return null;
  }
}

export function sshArguments(port) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new RangeError('无效的本机端口');
  return [
    '-F',
    'none',
    '-T',
    '-o',
    'UserKnownHostsFile=tunnl.host',
    '-o',
    'StrictHostKeyChecking=yes',
    '-o',
    'HostKeyAlgorithms=ssh-ed25519',
    '-o',
    'IdentitiesOnly=yes',
    '-o',
    'IdentityFile=none',
    '-o',
    'IdentityAgent=none',
    '-o',
    'BatchMode=yes',
    '-o',
    'ExitOnForwardFailure=yes',
    '-o',
    'ConnectTimeout=12',
    '-o',
    'ServerAliveInterval=30',
    '-o',
    'ServerAliveCountMax=3',
    '-R',
    '80:127.0.0.1:' + port,
    'anonymous@proxy.tunnl.gg',
    'output=json',
  ];
}
