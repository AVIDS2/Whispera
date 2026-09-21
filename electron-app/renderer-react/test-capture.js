import { chromium } from 'playwright';

async function capture() {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1024, height: 768 } });
  await page.goto('http://127.0.0.1:4173');
  await page.waitForTimeout(1500);

  // 点击底部的对话气泡按钮打开对话抽屉
  const chatBtn = page.locator('button[title="查看对话记录"]');
  await chatBtn.click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: 'companion-chat-preview.png' });

  // 点击右上角设置
  const settingsBtn = page.locator('button[title="角色与系统设置"]');
  await settingsBtn.click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: 'companion-settings-preview.png' });

  await browser.close();
}

capture().catch(console.error);
