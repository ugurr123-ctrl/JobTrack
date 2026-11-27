import { PanelTopOpen, X } from 'lucide-react';
import { useState } from 'react';
import type { SimulatedTabContext } from './chrome/extensionApi';
import { DashboardApp } from './dashboard/DashboardApp';
import { PopupApp } from './popup/PopupApp';

type PreviewTabPreset = 'json-ld' | 'no-json-ld' | 'restricted';

const PREVIEW_TAB_PRESETS: Record<
  PreviewTabPreset,
  { label: string; tab: SimulatedTabContext }
> = {
  'json-ld': {
    label: 'Job page (JSON-LD)',
    tab: {
      title: 'Senior Frontend Engineer – Northwind Systems',
      url: 'https://careers.northwind.example/jobs/view?currentJobId=849201&utm_source=newsletter&fbclid=abc123',
      accessible: true,
      jsonLdBlocks: [
        JSON.stringify({
          '@context': 'https://schema.org',
          '@type': 'JobPosting',
          title: 'Senior Frontend Engineer',
          hiringOrganization: {
            '@type': 'Organization',
            name: 'Northwind Systems',
          },
          jobLocation: {
            '@type': 'Place',
            address: {
              '@type': 'PostalAddress',
              addressLocality: 'Berlin',
              addressCountry: 'DE',
            },
          },
        }),
      ],
    },
  },
  'no-json-ld': {
    label: 'Plain page (no JSON-LD)',
    tab: {
      title: 'Product Designer | Meridian Labs Careers',
      url: 'https://meridian.example/careers/product-designer?gh_jid=55129&utm_campaign=spring',
      accessible: true,
      jsonLdBlocks: [],
    },
  },
  restricted: {
    label: 'Chrome internal tab',
    tab: {
      title: 'Extensions',
      url: 'chrome://extensions/',
      accessible: false,
      jsonLdBlocks: [],
    },
  },
};

export default function App() {
  const [popupOpen, setPopupOpen] = useState(false);
  const [tabPreset, setTabPreset] = useState<PreviewTabPreset>('json-ld');
  const [selectedFromPopup, setSelectedFromPopup] = useState<string | null>(
    null
  );

  return (
    <div className="relative min-h-screen">
      <DashboardApp
        externalSelectedId={selectedFromPopup}
        onExternalSelectionHandled={() => setSelectedFromPopup(null)}
        extraHeaderAction={
          <button
            type="button"
            onClick={() => setPopupOpen((open) => !open)}
            className="w-full inline-flex items-center justify-center gap-1.5 h-9 px-3 text-xs font-semibold text-[#6D28D9] bg-[#F5F3FF] hover:bg-[#EDE9FE] border border-[#DDD6FE] rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6D28D9] cursor-pointer whitespace-nowrap"
          >
            <PanelTopOpen className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{popupOpen ? 'Close popup' : 'Preview popup'}</span>
          </button>
        }
      />

      {/* Interactive 380px Extension Popup Preview */}
      {popupOpen ? (
        <div className="fixed bottom-4 right-4 z-50 flex flex-col items-end gap-2 max-w-[calc(100vw-2rem)]">
          <div className="w-[380px] max-w-full bg-white border border-[#CBD5E1] rounded-lg shadow-xl overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[#F1F5F9] border-b border-[#E2E8F0]">
              <label
                htmlFor="preview-tab-select"
                className="text-xs font-medium text-[#334155] whitespace-nowrap"
              >
                Active tab
              </label>
              <select
                id="preview-tab-select"
                value={tabPreset}
                onChange={(e) =>
                  setTabPreset(e.target.value as PreviewTabPreset)
                }
                className="flex-1 h-7 px-2 text-xs text-[#0F172A] bg-white border border-[#CBD5E1] rounded focus-visible:outline-2 focus-visible:outline-[#6D28D9]"
              >
                {(Object.keys(PREVIEW_TAB_PRESETS) as PreviewTabPreset[]).map(
                  (key) => (
                    <option key={key} value={key}>
                      {PREVIEW_TAB_PRESETS[key].label}
                    </option>
                  )
                )}
              </select>
              <button
                type="button"
                aria-label="Close popup preview"
                onClick={() => setPopupOpen(false)}
                className="h-7 w-7 inline-flex items-center justify-center rounded text-[#475569] hover:text-[#0F172A] hover:bg-[#E2E8F0] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            <PopupApp
              simulatedTab={PREVIEW_TAB_PRESETS[tabPreset].tab}
              onOpenDashboard={(applicationId) => {
                if (applicationId) {
                  setSelectedFromPopup(applicationId);
                }
                setPopupOpen(false);
              }}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
