import { chromium } from 'playwright-core';
import fs from 'node:fs/promises';

const runtime = JSON.parse(await fs.readFile('evidence/session/runtime.json', 'utf8'));
const embedUrl = runtime.localStorage.power_bi_url.preview.split('|')[0];
const browser = await chromium.launch({ executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: 'pt-BR' });
const result = { models: [], schemas: [], queryCount: 0, errors: [] };
page.on('pageerror', (error) => result.errors.push(error.message));
page.on('response', async (response) => {
  const url = response.url();
  try {
    if (url.includes('modelsAndExploration')) {
      const body = await response.json();
      result.models.push({
        models: body.models?.map((model) => ({ displayName: model.displayName, directQueryMode: model.directQueryMode, storageMode: model.storageMode, sizeInMBs: model.sizeInMBs, cachedModelEnabled: model.cachedModelEnabled, refreshSchedule: model.refreshSchedule, lastRefreshTime: model.lastRefreshTime, LastRefreshTime: model.LastRefreshTime, nextRefreshTime: model.nextRefreshTime, isInEnterpriseCapacity: model.isInEnterpriseCapacity, sharedFromEnterpriseCapacitySku: model.sharedFromEnterpriseCapacitySku })),
        sections: body.exploration?.sections?.map((section) => ({ displayName: section.displayName, visualCount: section.visualContainers?.length })),
        pages: body.explorationContent?.pages?.map((section) => ({ displayName: section.displayName, visualCount: section.visualContainers?.length })),
      });
    }
    if (url.includes('conceptualschema')) {
      const body = await response.json();
      for (const schema of body.schemas || []) result.schemas.push({ entities: schema.schema?.Entities?.map((entity) => ({ name: entity.Name, edmName: entity.EdmName, private: entity.Private || false, properties: entity.Properties?.map((property) => ({ name: property.Name, dataType: property.DataType, format: property.FormatString, kind: property.Measure ? 'measure' : property.Column ? 'column' : 'other', hidden: property.Hidden || false })), relationships: entity.NavigationProperties?.map((relation) => ({ target: relation.TargetEntity, sourceMultiplicity: relation.SourceMultiplicity, targetMultiplicity: relation.TargetMultiplicity, active: relation.Active })) })) });
    }
    if (url.includes('querydata')) result.queryCount++;
  } catch (error) { result.errors.push(String(error)); }
});
await page.goto(embedUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(45000);
await fs.writeFile('evidence/powerbi-metadata.json', JSON.stringify(result, null, 2));
await browser.close();
console.log(JSON.stringify({ models: result.models.length, schemas: result.schemas.length, entities: result.schemas[0]?.entities?.length, queryCount: result.queryCount, errors: result.errors }, null, 2));
