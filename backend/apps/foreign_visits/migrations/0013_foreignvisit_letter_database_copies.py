from django.core.files.storage import default_storage
from django.db import migrations, models


def backfill_letter_database_copies(apps, schema_editor):
    ForeignVisit = apps.get_model("foreign_visits", "ForeignVisit")
    for field_name in ("nomination_letter", "departure_approval_letter"):
        data_field = f"{field_name}_data"
        visits = (
            ForeignVisit.objects.exclude(**{field_name: None})
            .exclude(**{field_name: ""})
            .only("id", field_name)
            .iterator()
        )
        for visit in visits:
            name = getattr(visit, field_name)
            if not name:
                continue
            try:
                if not default_storage.exists(name):
                    continue
                with default_storage.open(name, "rb") as stored:
                    content = stored.read()
            except OSError:
                continue
            setattr(visit, data_field, content)
            visit.save(update_fields=[data_field])


class Migration(migrations.Migration):

    dependencies = [
        ("foreign_visits", "0012_foreignvisit_letters_and_arrangement_label"),
    ]

    operations = [
        migrations.AddField(
            model_name="foreignvisit",
            name="departure_approval_letter_data",
            field=models.BinaryField(
                blank=True,
                editable=False,
                null=True,
                verbose_name="Departure Approval Letter (Database Copy)",
            ),
        ),
        migrations.AddField(
            model_name="foreignvisit",
            name="nomination_letter_data",
            field=models.BinaryField(
                blank=True,
                editable=False,
                null=True,
                verbose_name="Nomination Letter (Database Copy)",
            ),
        ),
        migrations.RunPython(
            backfill_letter_database_copies,
            migrations.RunPython.noop,
        ),
    ]
