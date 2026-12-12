"""Finding Classroom hosts on the local network. Discoverers are a registry, so another mechanism (a UDP
broadcast, a school's own directory) is one new module. The built-in one is mDNS/Bonjour (zeroconf);
typing the host's address always works as well."""

from __future__ import annotations

import socket
import time
from typing import Any, Protocol, runtime_checkable

from scholardesk.classroom import SERVICE_TYPE
from scholardesk.net import is_private_host
from scholardesk.registry import Registry, registry


@runtime_checkable
class Discoverer(Protocol):
    def discover(self, timeout: float) -> list[dict[str, Any]]: ...


@runtime_checkable
class Advertiser(Protocol):
    def advertise(
        self, name: str, port: int, addresses: list[str], props: dict[str, str]
    ) -> Any: ...


DISCOVERERS: Registry[type[Discoverer]] = registry("classroom_discovery", protocol=Discoverer)
ADVERTISERS: Registry[type[Advertiser]] = registry("classroom_advertisers", protocol=Advertiser)


def lan_addresses() -> list[str]:
    """This computer's private IPv4 addresses (what students type or discover). Read from the network
    interfaces, so no name lookup (and no network traffic) is involved."""
    import psutil

    found: list[str] = []
    try:
        for addrs in psutil.net_if_addrs().values():
            for a in addrs:
                if (
                    a.family == socket.AF_INET
                    and not a.address.startswith("127.")
                    and is_private_host(a.address)
                ):
                    found.append(a.address)
    except Exception:  # noqa: BLE001 - some sandboxes forbid reading interfaces
        pass
    return found


@DISCOVERERS.register("mdns", label="Bonjour / mDNS", priority=10)
class MdnsDiscoverer:
    def discover(self, timeout: float) -> list[dict[str, Any]]:
        from zeroconf import ServiceBrowser, ServiceListener, Zeroconf

        hits: dict[str, dict[str, Any]] = {}

        class Listener(ServiceListener):
            def add_service(self, zc: Zeroconf, type_: str, name: str) -> None:
                info = zc.get_service_info(type_, name, 1500)
                if info is None:
                    return
                props = {k.decode(): (v or b"").decode() for k, v in info.properties.items()}
                addrs = info.parsed_addresses()
                if addrs:
                    hits[name] = {
                        "name": props.get("name") or name.split(".")[0],
                        "host": addrs[0],
                        "port": info.port,
                        "model": props.get("model", ""),
                        "source": "mdns",
                    }

            def update_service(self, zc: Zeroconf, type_: str, name: str) -> None:
                self.add_service(zc, type_, name)

            def remove_service(self, zc: Zeroconf, type_: str, name: str) -> None:
                hits.pop(name, None)

        zc = Zeroconf()
        try:
            ServiceBrowser(zc, SERVICE_TYPE, Listener())
            time.sleep(timeout)
        finally:
            zc.close()
        return list(hits.values())


@ADVERTISERS.register("mdns", label="Bonjour / mDNS", priority=10)
class MdnsAdvertiser:
    def advertise(self, name: str, port: int, addresses: list[str], props: dict[str, str]) -> Any:
        from zeroconf import ServiceInfo, Zeroconf

        safe = "".join(c for c in name if c.isalnum() or c in " -_")[:40] or "ScholarDesk class"
        info = ServiceInfo(
            SERVICE_TYPE,
            f"{safe}.{SERVICE_TYPE}",
            addresses=[socket.inet_aton(a) for a in addresses],
            port=port,
            properties=props,
        )
        zc = Zeroconf()
        zc.register_service(info)

        class Handle:
            def close(self) -> None:
                try:
                    zc.unregister_service(info)
                finally:
                    zc.close()

        return Handle()


def discover_all(timeout: float = 2.5) -> list[dict[str, Any]]:
    """Hosts found by every registered discoverer (one failing never hides the others)."""
    DISCOVERERS.autodiscover("scholardesk.classroom")
    out: list[dict[str, Any]] = []
    seen: set[tuple[str, int]] = set()
    for e in sorted(DISCOVERERS.entries(), key=lambda x: -x.priority):
        try:
            found = DISCOVERERS.create(e.key).discover(timeout)
        except Exception:  # noqa: BLE001 - no multicast, firewall, no network: just "nothing found"
            continue
        for h in found:
            key = (str(h["host"]), int(h["port"]))
            if key not in seen:
                seen.add(key)
                out.append(h)
    return out
