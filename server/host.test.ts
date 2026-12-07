import { expect, test } from "bun:test";
import { parseImages } from "./host";

const LISTING = `REF                                         TYPE                                                      DIGEST                                                                  SIZE      PLATFORMS   LABELS
docker.io/library/supervisor-bun:1.4.5      application/vnd.docker.distribution.manifest.v2+json      sha256:${"a".repeat(64)} 310.2 MiB linux/amd64 io.cri-containerd.image=managed
docker.io/searxng/searxng:latest            application/vnd.oci.image.index.v1+json                   sha256:${"b".repeat(64)} 73.8 MiB  linux/amd64 io.cri-containerd.image=managed
docker.io/searxng/searxng@sha256:${"b".repeat(64)} application/vnd.oci.image.index.v1+json            sha256:${"b".repeat(64)} 73.8 MiB  linux/amd64 io.cri-containerd.image=managed
sha256:${"c".repeat(64)}                    application/vnd.oci.image.index.v1+json                   sha256:${"b".repeat(64)} 73.8 MiB  linux/amd64 io.cri-containerd.image=managed
registry.k8s.io/pause:3.10                  application/vnd.oci.image.index.v1+json                   sha256:${"d".repeat(64)} 320.0 KiB linux/amd64 io.cri-containerd.image=managed
ghcr.io/old/thing:v1                        application/vnd.oci.image.index.v1+json                   sha256:${"e".repeat(64)} 1.5 GiB   linux/amd64 io.cri-containerd.image=managed
quay.io/running/by-digest:v2                application/vnd.oci.image.index.v1+json                   sha256:${"f".repeat(64)} 10.0 MiB  linux/amd64 io.cri-containerd.image=managed
`;

test("only an image no workload names, no container runs and that is not the pause image counts as unused", () => {
  const images = parseImages(LISTING, new Set(["supervisor-bun:1.4.5", "searxng/searxng:latest"]), new Set([`sha256:${"f".repeat(64)}`]));
  expect(images.map((i) => [i.names[0], i.used])).toEqual([
    ["ghcr.io/old/thing:v1", false],
    ["supervisor-bun:1.4.5", true],
    ["searxng/searxng:latest", true],
    ["quay.io/running/by-digest:v2", true],
    ["registry.k8s.io/pause:3.10", true],
  ]);
  expect(images[0].bytes).toBe(1.5 * 2 ** 30);
  expect(images.find((i) => i.names[0] === "searxng/searxng:latest")!.refs).toHaveLength(3);
});
