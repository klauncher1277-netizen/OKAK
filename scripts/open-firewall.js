if (process.env.RENDER || process.env.RAILWAY_ENVIRONMENT || process.env.FLY_APP_NAME) {
  return;
}

const { execSync } = require('child_process');

const RULE = 'okak LAN';
const PORT = process.env.PORT || 3000;

try {
  execSync(`netsh advfirewall firewall show rule name="${RULE}"`, { stdio: 'ignore' });
} catch {
  try {
    execSync(
      `netsh advfirewall firewall add rule name="${RULE}" dir=in action=allow protocol=TCP localport=${PORT} profile=private,domain`,
      { stdio: 'inherit' }
    );
    console.log(`Брандмауэр: разрешён входящий порт ${PORT}`);
  } catch {
    console.warn(`Не удалось открыть порт ${PORT} в брандмауэре.`);
    console.warn('Запустите «Запуск для сети.bat» от имени администратора.');
  }
}
