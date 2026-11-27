#!/usr/bin/env python3
"""SuperPNJ — buat bucket MinIO (public-assets + private-docs) + roundtrip uji.

Dipakai karena `mc` tidak bisa diunduh: Docker Hub menolak akses ke
minio/mc ("requested access to the resource is denied", 25 Nov 2026) dan
GitHub asset mc 404. Skrip ini hanya memakai Python stdlib (SigV4 manual)
— tanpa boto3/awscli/mc.

Pakai:
  python3 scripts/mk-minio-buckets.py [endpoint] [access] [secret]
Default: http://127.0.0.1:9002 minioadmin minioadmin (MinIO dockerized lokal).
Untuk stack binary: endpoint http://127.0.0.1:9000.
"""
import hashlib
import hmac
import http.client
import sys
import urllib.parse
from datetime import datetime, timezone

ENDPOINT = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:9002"
ACCESS = sys.argv[2] if len(sys.argv) > 2 else "minioadmin"
SECRET = sys.argv[3] if len(sys.argv) > 3 else "minioadmin"
BUCKETS = ["public-assets", "private-docs", "superpnj"]
REGION = "us-east-1"


def sign(key, msg):
    return hmac.new(key, msg.encode(), hashlib.sha256).digest()


def s3_request(method, path, body=b"", content_type="application/octet-stream"):
    now = datetime.now(timezone.utc)
    amz = now.strftime("%Y%m%dT%H%M%SZ")
    date = now.strftime("%Y%m%d")
    parsed = urllib.parse.urlparse(ENDPOINT)
    host = parsed.netloc  # termasuk port, mis. 127.0.0.1:9002
    payload_hash = hashlib.sha256(body).hexdigest()
    # Header yang DITANDATANGANI harus persis sama dengan yang DIKIRIM —
    # MinIO menolak bila ada header tak bertanda (urllib menambahkan
    # Accept-Encoding/User-Agent sendiri, jadi dipakai http.client dengan
    # skip_accept_encoding=1 + semua header ditulis manual di sini).
    headers = {
        "Host": host,
        "Content-Length": str(len(body)),
        "Content-Type": content_type,
        "x-amz-content-sha256": payload_hash,
        "x-amz-date": amz,
    }
    # SignedHeaders WAJIB huruf kecil semua (AWS SigV4) — bug sebelumnya:
    # join memakai case asli ("Content-Length;...") sehingga MinIO menolak
    # dengan "headers present which were not signed".
    signed = ";".join(sorted(k.lower() for k in headers))
    canon_headers = "".join(f"{k.lower()}:{headers[k].strip()}\n" for k in sorted(headers, key=str.lower))
    canon = f"{method}\n{path}\n\n{canon_headers}\n{signed}\n{payload_hash}"
    scope = f"{date}/{REGION}/s3/aws4_request"
    string_to_sign = f"AWS4-HMAC-SHA256\n{amz}\n{scope}\n{hashlib.sha256(canon.encode()).hexdigest()}"
    k = sign(("AWS4" + SECRET).encode(), date)
    k = sign(k, REGION)
    k = sign(k, "s3")
    k = sign(k, "aws4_request")
    sig = hmac.new(k, string_to_sign.encode(), hashlib.sha256).hexdigest()
    headers["Authorization"] = (
        f"AWS4-HMAC-SHA256 Credential={ACCESS}/{scope}, "
        f"SignedHeaders={signed}, Signature={sig}"
    )
    conn = http.client.HTTPConnection(parsed.hostname, parsed.port, timeout=15)
    conn.putrequest(method, path, skip_host=1, skip_accept_encoding=1)
    for key in sorted(headers, key=str.lower):
        conn.putheader(key, headers[key])
    conn.endheaders(body if body else None)
    resp = conn.getresponse()
    data = resp.read()
    conn.close()
    return resp.status, data


def main():
    for bucket in BUCKETS:
        status, _ = s3_request("PUT", f"/{bucket}")
        print(f"mb {bucket}: {status} {'OK' if status in (200, 409) else 'GAGAL'}")
        assert status in (200, 409), f"buat bucket {bucket} gagal: {status}"
    # Roundtrip: tulis 1 objek ke tiap bucket, baca kembali.
    for bucket in BUCKETS:
        body = f"superpnj-dockerized-test {bucket}".encode()
        status, _ = s3_request("PUT", f"/{bucket}/_test.txt", body, "text/plain")
        print(f"put {bucket}/_test.txt: {status}")
        assert status == 200, f"put {bucket} gagal: {status}"
        status, data = s3_request("GET", f"/{bucket}/_test.txt")
        print(f"get {bucket}/_test.txt: {status} {len(data)} byte")
        assert status == 200 and data == body, f"roundtrip {bucket} gagal"
        status, _ = s3_request("DELETE", f"/{bucket}/_test.txt")
        print(f"del {bucket}/_test.txt: {status}")
    print("BUCKET OK: public-assets + private-docs (roundtrip per bucket lolos)")


if __name__ == "__main__":
    main()
