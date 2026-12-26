"""Read two finalized Bittensor metagraphs. No wallet or local node needed."""

import argparse
import json
from pathlib import Path

import xxhash
from websockets.sync.client import connect

from uid_replay import FINNEY, FORMAT, fingerprint, validate

ARCHIVE = "wss://archive.chain.opentensor.ai:443"


def twox128(name):
    return "".join(
        xxhash.xxh64(name, seed=seed).intdigest().to_bytes(8, "little").hex() for seed in range(2)
    )


def key(name, subnet, uid=None):
    """SubtensorModule uses the Identity hasher on these u16 storage map keys."""
    suffix = subnet.to_bytes(2, "little").hex()
    if uid is not None:
        suffix += uid.to_bytes(2, "little").hex()
    return "0x" + twox128("SubtensorModule") + twox128(name) + suffix


def number(raw, size):
    if raw is None:
        return None
    if not raw.startswith("0x") or len(raw) != 2 + size * 2:
        raise ValueError(f"Unexpected SCALE value, expected {size} bytes")
    return int.from_bytes(bytes.fromhex(raw[2:]), "little")


class Reader:
    def __init__(self, socket):
        self.socket = socket
        self.seq = 0

    def rpc(self, method, *params):
        self.seq += 1
        self.socket.send(
            json.dumps({"id": self.seq, "jsonrpc": "2.0", "method": method, "params": params})
        )
        reply = json.loads(self.socket.recv(timeout=30))
        if reply.get("id") != self.seq:
            raise RuntimeError("RPC response ID does not match request")
        if "error" in reply or reply.get("result") is None:
            raise RuntimeError(
                f"{method} unavailable at this block. Try an archive node. "
                + str(reply.get("error", {}).get("message", ""))[:120]
            )
        return reply["result"]

    def values(self, keys, block_hash):
        result = {}
        for start in range(0, len(keys), 128):
            batch = keys[start : start + 128]
            changes = self.rpc("state_queryStorageAt", batch, block_hash)
            if len(changes) != 1 or changes[0]["block"] != block_hash:
                raise RuntimeError("Unpinned storage result")
            received = changes[0]["changes"]
            if len(received) != len(batch) or set(dict(received)) != set(batch):
                raise RuntimeError("Incomplete storage response")
            result.update(received)
        return [result[k] for k in keys]

    def snapshot(self, subnet, height):
        block_hash = self.rpc("chain_getBlockHash", height)
        header = self.rpc("chain_getHeader", block_hash)
        if int(header["number"], 16) != height:
            raise RuntimeError("Height mismatch")
        info = ("SubnetworkN", "NetworkRegisteredAt", "RegisteredSubnetCounter")
        size, started, incarnation = self.values([key(k, subnet) for k in info], block_hash)
        n = number(size, 2)
        if not n:
            raise ValueError(f"No members at height {height} on SN{subnet}")
        if n > 4096:
            raise ValueError("This reader supports up to 4096 UIDs per subnet")
        names = ("Keys", "BlockAtRegistration")
        keys = [key(name, subnet, uid) for uid in range(n) for name in names]
        values = self.values(keys, block_hash)
        members = []
        for uid in range(n):
            hotkey, registered = values[2 * uid : 2 * uid + 2]
            if not hotkey or not hotkey.startswith("0x") or len(hotkey) != 66:
                raise ValueError(f"Unexpected hotkey at UID {uid}. Refusing a partial snapshot.")
            members.append([uid, fingerprint(hotkey), number(registered, 8)])
        return validate(
            {
                "genesis": FINNEY,
                "netuid": subnet,
                "height": height,
                "block_hash": block_hash,
                "network_registered_at": number(started, 8),
                "incarnation": number(incarnation, 8),
                "size": n,
                "members": members,
            }
        )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--netuid", type=int, required=True)
    parser.add_argument("--before", type=int, required=True, help="Earlier block height")
    parser.add_argument("--after", type=int, required=True, help="Later finalized block height")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    if not (0 <= args.netuid <= 65535 and 0 < args.before < args.after):
        parser.error("Supply a uint16 netuid and two increasing positive heights.")
    with connect(ARCHIVE, open_timeout=15, close_timeout=3) as sock:
        reader = Reader(sock)
        if reader.rpc("chain_getBlockHash", 0) != FINNEY:
            raise RuntimeError("This is not Bittensor Finney")
        head = reader.rpc("chain_getFinalizedHead")
        last = int(reader.rpc("chain_getHeader", head)["number"], 16)
        if args.after > last:
            parser.error(f"Height {args.after} is beyond finalized head {last}")
        bundle = {"format": FORMAT}
        for label in ("before", "after"):
            snap = reader.snapshot(args.netuid, getattr(args, label))
            print(
                label, snap["height"], snap["block_hash"], len(snap["members"]), "UIDs", flush=True
            )
            bundle[label] = snap
    args.out.write_bytes(
        (json.dumps(bundle, sort_keys=True, separators=(",", ":")) + "\n").encode()
    )


if __name__ == "__main__":
    main()
