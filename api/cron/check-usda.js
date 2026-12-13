import { neon } from '@neondatabase/serverless';
import { syncFromAphis } from '../_lib/sync.js';

export default async function handler(req, res) {
  const authHeader = req.headers['authorization'];
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  try {
    const sql = neon(process.env.DATABASE_URL);
    const results = { aphis: await syncFromAphis(sql), announcements: null };

    // Secondary: USDA APHIS news announcements
    try {
      results.announcements = await fetchUSDANews(sql);
    } catch (err) {
      console.error('USDA news fetch failed:', err.message);
      results.announcements = { error: err.message };
    }

    const summary = { checkedAt: new Date().toISOString(), results };
    console.log('USDA check complete:', JSON.stringify(summary));
    return res.status(200).json(summary);
  } catch (err) {
    console.error('USDA scraper error:', err);
    return res.status(500).json({ error: 'Scraper failed', message: err.message });
  }
}

async function fetchUSDANews(sql) {
  const url = 'https://www.aphis.usda.gov/news/agency-announcements';
  const response = await fetch(url, {
    headers: { 'User-Agent': 'ScrewwormTracker/1.0 (automated monitoring)' },
  });

  if (!response.ok) return { inserted: 0, error: `HTTP ${response.status}` };

  const html = await response.text();

  const screwwormLinks = [];
  const linkRegex = /href="([^"]*screwworm[^"]*)"/gi;
  let match;
  while ((match = linkRegex.exec(html)) !== null) {
    const href = match[1].startsWith('http') ? match[1] : `https://www.aphis.usda.gov${match[1]}`;
    if (!screwwormLinks.includes(href)) screwwormLinks.push(href);
  }

  return { inserted: 0, linksFound: screwwormLinks.length, links: screwwormLinks.slice(0, 5) };
}
