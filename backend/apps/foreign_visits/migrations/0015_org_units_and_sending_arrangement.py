from django.db import migrations, models
import django.db.models.deletion


def backfill_sending_arrangements_and_assignments(apps, schema_editor):
    ForeignVisit = apps.get_model("foreign_visits", "ForeignVisit")
    Employee = apps.get_model("employees", "Employee")
    EmployeeAssignment = apps.get_model("employees", "EmployeeAssignment")

    # Backfill EmployeeAssignment for existing employees
    for emp in Employee.objects.select_related("directorate").all():
        if emp.directorate_id and not EmployeeAssignment.objects.filter(
            employee=emp, is_current=True
        ).exists():
            EmployeeAssignment.objects.create(
                employee=emp,
                directorate_id=emp.directorate_id,
                department_id=emp.assigned_department_id,
                branch_id=emp.assigned_branch_id,
                sub_branch_id=emp.assigned_sub_branch_id,
                assignment_level="DIRECTORATE",
                is_current=True,
            )

    # Normalize legacy sending_arrangement values and backfill assigned/sending directorate
    ForeignVisit.objects.filter(sending_arrangement="OWN_OFFICE").update(
        sending_arrangement="OWN_DEPARTMENT"
    )
    ForeignVisit.objects.filter(sending_arrangement="ANOTHER_AGENCY").update(
        sending_arrangement="AGENCY"
    )
    for visit in ForeignVisit.objects.all():
        updates = {}
        if visit.sending_arrangement == "OWN_DEPARTMENT" and not visit.sending_directorate_id:
            updates["sending_directorate_id"] = visit.directorate_id
        if updates:
            ForeignVisit.objects.filter(pk=visit.pk).update(**updates)


class Migration(migrations.Migration):

    atomic = False

    dependencies = [
        ("employees", "0010_org_hierarchy_assignments_and_user_personnel"),
        ("foreign_visits", "0014_remove_agency_master"),
    ]

    operations = [
        migrations.AddField(
            model_name="foreignvisit",
            name="assigned_branch",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.PROTECT,
                related_name="assigned_foreign_visits",
                to="employees.branch",
                verbose_name="Assigned Branch / Office",
            ),
        ),
        migrations.AddField(
            model_name="foreignvisit",
            name="assigned_department",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.PROTECT,
                related_name="assigned_foreign_visits",
                to="employees.department",
                verbose_name="Assigned Department / Province / Division",
            ),
        ),
        migrations.AddField(
            model_name="foreignvisit",
            name="assigned_sub_branch",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.PROTECT,
                related_name="assigned_foreign_visits",
                to="employees.subbranch",
                verbose_name="Assigned Sub Branch",
            ),
        ),
        migrations.AddField(
            model_name="foreignvisit",
            name="sending_branch",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.PROTECT,
                related_name="sent_foreign_visits",
                to="employees.branch",
                verbose_name="Sending Branch / Office",
            ),
        ),
        migrations.AddField(
            model_name="foreignvisit",
            name="sending_department",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.PROTECT,
                related_name="sent_foreign_visits",
                to="employees.department",
                verbose_name="Sending Department / Province / Division",
            ),
        ),
        migrations.AddField(
            model_name="foreignvisit",
            name="sending_directorate",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.PROTECT,
                related_name="sent_foreign_visits",
                to="employees.directorate",
                verbose_name="Sending Directorate",
            ),
        ),
        migrations.AddField(
            model_name="foreignvisit",
            name="sending_sub_branch",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.PROTECT,
                related_name="sent_foreign_visits",
                to="employees.subbranch",
                verbose_name="Sending Sub Branch",
            ),
        ),
        migrations.AlterField(
            model_name="foreignvisit",
            name="sending_arrangement",
            field=models.CharField(
                blank=True,
                choices=[
                    ("OWN_DEPARTMENT", "Own Department"),
                    ("ANOTHER_OFFICE", "Another Office"),
                    ("AGENCY", "Agency"),
                ],
                default="",
                max_length=20,
                verbose_name="Sending Arrangement",
            ),
        ),
        migrations.RunPython(
            backfill_sending_arrangements_and_assignments,
            migrations.RunPython.noop,
        ),
    ]
