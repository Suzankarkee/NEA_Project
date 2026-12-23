from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("foreign_visits", "0011_remove_agency_contact_person"),
    ]

    operations = [
        migrations.AddField(
            model_name="foreignvisit",
            name="departure_approval_letter",
            field=models.FileField(
                blank=True,
                null=True,
                upload_to="foreign_visits/departure_approval_letters/",
                verbose_name="Departure Approval Letter",
            ),
        ),
        migrations.AddField(
            model_name="foreignvisit",
            name="nomination_letter",
            field=models.FileField(
                blank=True,
                null=True,
                upload_to="foreign_visits/nomination_letters/",
                verbose_name="Nomination Letter",
            ),
        ),
        migrations.AlterField(
            model_name="foreignvisit",
            name="sending_arrangement",
            field=models.CharField(
                blank=True,
                choices=[
                    ("OWN_OFFICE", "Own Office"),
                    ("ANOTHER_OFFICE", "Another Office"),
                    ("ANOTHER_AGENCY", "Agency"),
                ],
                default="",
                max_length=20,
                verbose_name="Sending Arrangement",
            ),
        ),
    ]
