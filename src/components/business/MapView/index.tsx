import { useEffect, useState } from 'react';
import type { FC, ReactNode } from 'react';
import { Alert } from 'antd';
import { mapApi } from '@/api/map';
import { isRealApi } from '@/utils/dataSource';
import { AdvancedMarker, APIProvider, InfoWindow, Map, useMap } from '@vis.gl/react-google-maps';
import type { Customer } from '@/types/customer';

export interface MapViewProps {
  /** 客戶分店清單（已套用篩選），僅具有效經緯度之項目會顯示標記 */
  customers: Customer[];
  /** 地圖中心點，未提供時使用預設值（台灣中心附近） */
  center?: { lat: number; lng: number };
  zoom?: number;
  markerColorByCustomerId?: Record<string, string>;
  /** 標記圓圈正中央顯示的文字（例如路次編號「1」「2」，或未指定時的「?」），未提供時不顯示 */
  markerBadgeByCustomerId?: Record<string, string>;
  onMarkerClick?: (customer: Customer) => void;
  /** 自訂彈出視窗的整個內容（例如任務詳細）；未提供時顯示預設的集團、分店、地址 */
  renderPopup?: (customer: Customer) => ReactNode;
}

/** 預設地圖中心（台灣本島中心） */
const DEFAULT_CENTER: { lat: number; lng: number } = { lat: 23.8, lng: 120.97 };
const DEFAULT_ZOOM = 8;
const ECOLAB_BLUE = '#0067a0';

/**
 * 台灣地理邊界限制。
 * 西界放寬到 118.0 以涵蓋金門（約 118.4）；澎湖約 119.5、東界到 122.8 涵蓋東部。
 */
const TAIWAN_BOUNDS = { south: 21.5, west: 118.0, north: 26.2, east: 122.8 };

/**
 * 沒有設定 Map ID 時的開發用預設值。
 * AdvancedMarker 必須有 Map ID；正式環境請在 Google Cloud 建立 Map ID 並設定 VITE_GOOGLE_MAP_ID。
 */
const DEMO_MAP_ID = 'DEMO_MAP_ID';

/** 讓父層改變 center / zoom 時，同步移動既有地圖（不重新建立地圖，避免多算一次 map load） */
const CameraSync: FC<{ center?: { lat: number; lng: number }; zoom: number }> = ({
  center,
  zoom,
}) => {
  const map = useMap();
  const lat = center?.lat;
  const lng = center?.lng;

  useEffect(() => {
    if (!map) return;
    if (lat !== undefined && lng !== undefined) {
      map.panTo({ lat, lng });
    } else {
      map.panTo(DEFAULT_CENTER);
    }
    map.setZoom(zoom);
  }, [map, lat, lng, zoom]);

  return null;
};

type MapLoadGate = 'checking' | 'allowed' | 'denied';

/** 同一瞬間（例如 React 開發模式的重複掛載）只向後端登記一次，避免多算 */
let recentReserve: { at: number; promise: Promise<boolean> } | null = null;
const reserveMapLoad = (): Promise<boolean> => {
  const now = Date.now();
  if (recentReserve && now - recentReserve.at < 2000) return recentReserve.promise;
  const promise = mapApi
    .reserveLoad()
    .then((res) => res.data.data.allowed !== false)
    // 查不到用量（網路或後端暫時異常）時不擋地圖；最後一道防線是 Google Cloud 的配額上限
    .catch(() => true);
  recentReserve = { at: now, promise };
  return promise;
};

/**
 * 建立 Google 地圖前先向後端登記一次載入（每次建立 Map 物件算一次 Dynamic Maps 計費）。
 * 後端回 allowed:false（本月已達上限）時回傳 denied，由畫面顯示說明而不載入地圖。
 * 沒有金鑰或使用模擬資料時不檢查。
 */
const useMapLoadGate = (enabled: boolean): MapLoadGate => {
  const needCheck = enabled && isRealApi;
  const [gate, setGate] = useState<MapLoadGate>(needCheck ? 'checking' : 'allowed');

  useEffect(() => {
    if (!needCheck) return undefined;
    let cancelled = false;
    void reserveMapLoad().then((allowed) => {
      if (!cancelled) setGate(allowed ? 'allowed' : 'denied');
    });
    return () => {
      cancelled = true;
    };
  }, [needCheck]);

  return gate;
};

/**
 * MapView - 地圖檢視元件（Google Maps）
 *
 * 於地圖上顯示客戶分店位置標記，並以群組色彩區分標記。
 *
 * 色彩區分之解讀（Requirement 15.2）：
 * Customer 資料型別代表「客戶分店」而非「員工指派紀錄」，資料中並無每個分店對應
 * 之「主要指派員工群組」欄位。因此標記色彩以客戶本身之集團識別碼（groupId，即
 * 需求中「集團」概念）透過 getGroupColor 進行色碼指派，作為「群組色彩區分」之
 * 實務對應：同一集團之分店標記使用相同色彩，不同集團則使用不同色彩。
 *
 * 計費提醒：每次建立 Map 物件算一次 Dynamic Maps 載入。標記與資訊視窗是在既有
 * 地圖上增減，不會多算；Google 的 JS 腳本由 APIProvider 只載入一次。
 *
 * Validates: Requirements 15.1, 15.2
 */
const MapView: FC<MapViewProps> = ({
  customers,
  center,
  zoom = DEFAULT_ZOOM,
  markerColorByCustomerId = {},
  markerBadgeByCustomerId = {},
  onMarkerClick,
  renderPopup,
}) => {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
  const mapId = (import.meta.env.VITE_GOOGLE_MAP_ID as string | undefined) || DEMO_MAP_ID;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const gate = useMapLoadGate(Boolean(apiKey));

  // 僅保留具有效經緯度之客戶分店，缺少座標資料的分店不繪製標記
  const markers = customers.filter(
    (c) => typeof c.latitude === 'number' && typeof c.longitude === 'number',
  );
  const selected = markers.find((c) => c.id === selectedId);

  if (!apiKey) {
    return (
      <div data-testid="map-view" style={{ width: '100%', height: '100%' }}>
        <Alert
          type="warning"
          showIcon
          data-testid="map-missing-key"
          message="尚未設定 Google Maps 金鑰"
          description="請在 .env 設定 VITE_GOOGLE_MAPS_API_KEY（Maps JavaScript API 用的金鑰）後重新啟動。"
        />
      </div>
    );
  }

  if (gate === 'checking') {
    return <div data-testid="map-view" style={{ width: '100%', height: '100%', minHeight: 400 }} />;
  }

  if (gate === 'denied') {
    return (
      <div data-testid="map-view" style={{ width: '100%', height: '100%' }}>
        <Alert
          type="warning"
          showIcon
          data-testid="map-quota-exceeded"
          message="本月地圖載入次數已達上限"
          description="為避免產生費用，地圖暫停顯示，下個月自動恢復。如需繼續使用，請聯絡管理員。"
        />
      </div>
    );
  }

  return (
    <div data-testid="map-view" style={{ width: '100%', height: '100%' }}>
      <APIProvider apiKey={apiKey} language="zh-TW" region="TW">
        <Map
          defaultCenter={center ?? DEFAULT_CENTER}
          defaultZoom={zoom}
          minZoom={7}
          maxZoom={18}
          mapId={mapId}
          restriction={{ latLngBounds: TAIWAN_BOUNDS, strictBounds: false }}
          gestureHandling="greedy"
          zoomControl
          clickableIcons={false}
          streetViewControl={false}
          mapTypeControl={false}
          fullscreenControl={false}
          style={{ width: '100%', height: '100%', minHeight: 400 }}
          onClick={() => setSelectedId(null)}
        >
          <CameraSync center={center} zoom={zoom} />
          {markers.map((customer) => {
            const markerColor = markerColorByCustomerId[customer.id] ?? ECOLAB_BLUE;
            const badge = markerBadgeByCustomerId[customer.id];

            return (
              <AdvancedMarker
                key={customer.id}
                position={{ lat: customer.latitude as number, lng: customer.longitude as number }}
                title={`${customer.groupName} ${customer.branchName}`}
                onClick={() => {
                  setSelectedId(customer.id);
                  onMarkerClick?.(customer);
                }}
              >
                <div
                  data-testid={`map-marker-${customer.id}`}
                  data-color={markerColor}
                  style={{
                    width: 26,
                    height: 26,
                    borderRadius: '50%',
                    background: markerColor,
                    border: '3px solid #fff',
                    boxShadow: '0 1px 5px rgba(0, 0, 0, 0.55)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {badge && (
                    <span
                      data-testid={`map-marker-badge-${customer.id}`}
                      style={{
                        color: '#fff',
                        fontSize: 13,
                        fontWeight: 700,
                        lineHeight: 1,
                        textShadow: '0 1px 2px rgba(0, 0, 0, 0.6)',
                      }}
                    >
                      {badge}
                    </span>
                  )}
                </div>
              </AdvancedMarker>
            );
          })}
          {selected && (
            <InfoWindow
              position={{ lat: selected.latitude as number, lng: selected.longitude as number }}
              maxWidth={renderPopup ? 420 : undefined}
              onCloseClick={() => setSelectedId(null)}
            >
              {renderPopup ? (
                renderPopup(selected)
              ) : (
                <div data-testid={`map-popup-${selected.id}`} style={{ minWidth: 160 }}>
                  <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 2 }}>
                    {selected.groupName}
                  </div>
                  <div
                    style={{
                      color: '#1677ff',
                      fontWeight: 600,
                      fontSize: 12,
                      marginBottom: 4,
                    }}
                  >
                    {selected.branchName}
                  </div>
                  <div style={{ fontSize: 12, color: '#666' }}>{selected.address}</div>
                </div>
              )}
            </InfoWindow>
          )}
        </Map>
      </APIProvider>
    </div>
  );
};

export default MapView;
