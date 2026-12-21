"""Default mixed Locust test for NEA-FVMS.

Runs PublicUser traffic plus AuthenticatedUser traffic when NEA_USERNAME and
NEA_PASSWORD are configured (environment or scalability_test/.env).

Usage:
    locust -f locustfile.py --host http://127.0.0.1:8000
    ./scripts/run_load.sh
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from common import AuthenticatedUser, PublicUser  # noqa: E402,F401
