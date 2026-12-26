"""Report available bytes on the Mac startup disk."""

import json
import shutil


if __name__ == "__main__":
    disk = shutil.disk_usage("/")
    print(json.dumps({"free": disk.free, "total": disk.total}))
