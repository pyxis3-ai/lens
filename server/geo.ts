import { readFile } from "fs/promises";
import { isIP } from "net";
import { Reader, type AsnResponse, type CityResponse } from "maxmind";
import { config } from "./config";
import { memo } from "./cache";
import { HOST_ROOT, volumePaths } from "./host";
import type { Geo } from "../src/lib/types";

const readers = memo(config.geoipReloadInterval, async () => {
  const [namespace, claim] = config.geoipClaim.split("/");
  const volume = (await volumePaths()).find((v) => v.namespace === namespace && v.claim === claim);
  if (!volume) throw new Error(`no volume is bound to the claim ${config.geoipClaim}`);
  const [city, asn] = await Promise.all(["GeoLite2-City.mmdb", "GeoLite2-ASN.mmdb"].map((file) => readFile(`${HOST_ROOT}${volume.path}/${file}`)));
  return { city: new Reader<CityResponse>(city), asn: new Reader<AsnResponse>(asn) };
});

export async function locate(ips: string[]): Promise<Record<string, Geo>> {
  if (!config.hostAccess || !config.geoipClaim) return {};
  const { city, asn } = await readers();
  const found: Record<string, Geo> = {};
  for (const ip of ips.filter(isIP)) {
    const place = city.get(ip);
    const network = asn.get(ip);
    if (place || network)
      found[ip] = {
        country: place?.country?.iso_code ?? "",
        place: [place?.city?.names?.en, place?.country?.names?.en].filter(Boolean).join(", "),
        network: network?.autonomous_system_organization ?? "",
      };
  }
  return found;
}
