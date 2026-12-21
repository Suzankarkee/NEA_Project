# Generated manually for sponsor_agency_name field.

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('foreign_visits', '0008_remove_foreignvisit_foreignvisit_valid_tada_provider_pair_and_more'),
    ]

    operations = [
        migrations.AddField(
            model_name='foreignvisit',
            name='sponsor_agency_name',
            field=models.CharField(blank=True, default='', max_length=255, verbose_name='Agency / Sponsor (Manual)'),
        ),
    ]
