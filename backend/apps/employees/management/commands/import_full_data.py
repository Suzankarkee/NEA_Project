import json
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from apps.employees.bulk_import import parse_import_source, run_bulk_import


class Command(BaseCommand):
    help = "Bulk import full NEA data (hierarchy, employees, users, foreign visits) from .xlsx, .csv, or .json."

    def add_arguments(self, parser):
        parser.add_argument(
            "--file",
            required=True,
            help="Path to the .xlsx, .csv, or .json data file.",
        )
        parser.add_argument(
            "--dry-run",
            action="store_true",
            default=False,
            help="Validate the file and preview created/updated counts without saving.",
        )

    def handle(self, *args, **options):
        file_path = Path(options["file"])
        dry_run = bool(options["dry_run"])

        if not file_path.exists():
            raise CommandError(f"Import file not found: {file_path}")

        try:
            with file_path.open("rb") as handle:
                parsed = parse_import_source(file_obj=handle, file_name=file_path.name)
        except Exception as exc:
            raise CommandError(f"Failed to parse {file_path.name}: {exc}") from exc

        result = run_bulk_import(parsed, dry_run=dry_run)

        if result["errors"]:
            self.stderr.write(json.dumps(result, indent=2))
            raise CommandError(
                f"Import aborted with {len(result['errors'])} validation error(s). Nothing was saved."
            )

        prefix = "[DRY RUN] " if dry_run else ""
        self.stdout.write(self.style.SUCCESS(f"{prefix}Bulk import succeeded:"))
        self.stdout.write(json.dumps(result, indent=2))
