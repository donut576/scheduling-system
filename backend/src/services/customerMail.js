// 客戶通知信的收件人：主要聯絡人與備用窗口放收件者（To），通知信箱放副本（Cc）。
// 收件人顯示名稱和聯絡窗口一樣，用「集團名稱 分店名稱」。同一個信箱只會出現一次（To 優先，不分大小寫）。

export const customerDisplayName = (c) => [c.groupName, c.branchName].filter(Boolean).join(' ');

// c：mapCustomer 的結果（需要 groupName、branchName、contactEmail、backups、notifyEmails）。純函式，方便測試。
export const buildCustomerRecipients = (c) => {
  const name = customerDisplayName(c);
  const seen = new Set();
  const pick = (emails) => {
    const out = [];
    for (const raw of emails) {
      const address = String(raw ?? '').trim();
      const key = address.toLowerCase();
      if (!address || seen.has(key)) continue;
      seen.add(key);
      out.push({ name, address });
    }
    return out;
  };
  const to = pick([c.contactEmail, c.backups?.[0]?.email]);
  const cc = pick(c.notifyEmails ?? []);
  return { to, cc };
};
