from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ("employees", "0009_alter_employeeidentity_options"),
    ]

    operations = [
        migrations.AlterModelOptions(
            name="directorate",
            options={"ordering": ("sort_order", "name")},
        ),
        migrations.AddField(
            model_name="directorate",
            name="email",
            field=models.CharField(blank=True, default="", max_length=255),
        ),
        migrations.AddField(
            model_name="directorate",
            name="sort_order",
            field=models.PositiveIntegerField(default=0),
        ),
        migrations.AddField(
            model_name="directorate",
            name="username_ref",
            field=models.CharField(blank=True, default="", max_length=255),
        ),
        migrations.CreateModel(
            name="Department",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("name", models.CharField(max_length=255)),
                ("code", models.CharField(blank=True, default="", max_length=30)),
                (
                    "unit_type",
                    models.CharField(
                        choices=[
                            ("DEPARTMENT", "Department"),
                            ("PROVINCE", "Provincial / Division Office"),
                            ("DIVISION", "Division"),
                            ("SECTION", "Section"),
                        ],
                        default="DEPARTMENT",
                        max_length=20,
                    ),
                ),
                ("email", models.CharField(blank=True, default="", max_length=255)),
                ("sort_order", models.PositiveIntegerField(default=0)),
                ("is_active", models.BooleanField(default=True)),
                (
                    "directorate",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="departments",
                        to="employees.directorate",
                    ),
                ),
            ],
            options={
                "ordering": ("directorate__name", "sort_order", "name"),
                "constraints": [
                    models.UniqueConstraint(
                        fields=("directorate", "name"),
                        name="department_directorate_name_unique",
                    )
                ],
            },
        ),
        migrations.CreateModel(
            name="Branch",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("name", models.CharField(max_length=255)),
                ("code", models.CharField(blank=True, default="", max_length=30)),
                ("email", models.CharField(blank=True, default="", max_length=255)),
                ("sort_order", models.PositiveIntegerField(default=0)),
                ("is_active", models.BooleanField(default=True)),
                (
                    "department",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="branches",
                        to="employees.department",
                    ),
                ),
            ],
            options={
                "verbose_name_plural": "Branches",
                "ordering": ("department__name", "sort_order", "name"),
                "constraints": [
                    models.UniqueConstraint(
                        fields=("department", "name"),
                        name="branch_department_name_unique",
                    )
                ],
            },
        ),
        migrations.CreateModel(
            name="SubBranch",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("name", models.CharField(max_length=255)),
                ("code", models.CharField(blank=True, default="", max_length=30)),
                ("email", models.CharField(blank=True, default="", max_length=255)),
                ("sort_order", models.PositiveIntegerField(default=0)),
                ("is_active", models.BooleanField(default=True)),
                (
                    "branch",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="sub_branches",
                        to="employees.branch",
                    ),
                ),
            ],
            options={
                "verbose_name_plural": "Sub Branches",
                "ordering": ("branch__name", "sort_order", "name"),
                "constraints": [
                    models.UniqueConstraint(
                        fields=("branch", "name"),
                        name="subbranch_branch_name_unique",
                    )
                ],
            },
        ),
        migrations.AddField(
            model_name="employee",
            name="assigned_department",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.PROTECT,
                related_name="employees",
                to="employees.department",
                verbose_name="Assigned Department / Province / Division",
            ),
        ),
        migrations.AddField(
            model_name="employee",
            name="assigned_branch",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.PROTECT,
                related_name="employees",
                to="employees.branch",
                verbose_name="Assigned Branch / Office",
            ),
        ),
        migrations.AddField(
            model_name="employee",
            name="assigned_sub_branch",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.PROTECT,
                related_name="employees",
                to="employees.subbranch",
                verbose_name="Assigned Sub Branch",
            ),
        ),
        migrations.AlterField(
            model_name="employee",
            name="working_office",
            field=models.CharField(blank=True, default="", max_length=255, verbose_name="Working Office"),
        ),
        migrations.CreateModel(
            name="EmployeeAssignment",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                (
                    "assignment_level",
                    models.CharField(
                        choices=[
                            ("DIRECTORATE", "Directorate"),
                            ("DEPARTMENT", "Department / Province / Division"),
                            ("BRANCH", "Branch / Office"),
                            ("SUB_BRANCH", "Sub Branch"),
                        ],
                        default="DIRECTORATE",
                        max_length=20,
                    ),
                ),
                ("effective_from", models.DateField(blank=True, null=True)),
                ("effective_to", models.DateField(blank=True, null=True)),
                ("is_current", models.BooleanField(default=True)),
                ("remarks", models.CharField(blank=True, default="", max_length=255)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                (
                    "branch",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="employee_assignments",
                        to="employees.branch",
                    ),
                ),
                (
                    "department",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="employee_assignments",
                        to="employees.department",
                    ),
                ),
                (
                    "directorate",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="employee_assignments",
                        to="employees.directorate",
                    ),
                ),
                (
                    "employee",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="assignments",
                        to="employees.employee",
                    ),
                ),
                (
                    "sub_branch",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="employee_assignments",
                        to="employees.subbranch",
                    ),
                ),
            ],
            options={
                "ordering": ("-is_current", "-id"),
                "constraints": [
                    models.UniqueConstraint(
                        condition=models.Q(("is_current", True)),
                        fields=("employee",),
                        name="employeeassignment_one_current_per_employee",
                    )
                ],
            },
        ),
        migrations.RemoveConstraint(
            model_name="userprofile",
            name="userprofile_role_directorate_consistency",
        ),
        migrations.AlterField(
            model_name="userprofile",
            name="role",
            field=models.CharField(
                choices=[
                    ("ADMIN", "Admin"),
                    ("DIRECTORATE", "Directorate"),
                    ("DEPARTMENT", "Department / Province"),
                    ("BRANCH", "Branch / Office"),
                    ("SUB_BRANCH", "Sub Branch"),
                ],
                max_length=20,
            ),
        ),
        migrations.AddField(
            model_name="userprofile",
            name="branch",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.PROTECT,
                related_name="users",
                to="employees.branch",
            ),
        ),
        migrations.AddField(
            model_name="userprofile",
            name="can_export_reports",
            field=models.BooleanField(default=True),
        ),
        migrations.AddField(
            model_name="userprofile",
            name="can_manage_employees",
            field=models.BooleanField(default=True),
        ),
        migrations.AddField(
            model_name="userprofile",
            name="can_manage_org",
            field=models.BooleanField(default=False),
        ),
        migrations.AddField(
            model_name="userprofile",
            name="can_manage_visits",
            field=models.BooleanField(default=True),
        ),
        migrations.AddField(
            model_name="userprofile",
            name="department",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.PROTECT,
                related_name="users",
                to="employees.department",
            ),
        ),
        migrations.AddField(
            model_name="userprofile",
            name="designation",
            field=models.CharField(blank=True, default="", max_length=100),
        ),
        migrations.AddField(
            model_name="userprofile",
            name="email",
            field=models.EmailField(blank=True, default="", max_length=255),
        ),
        migrations.AddField(
            model_name="userprofile",
            name="employee",
            field=models.OneToOneField(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="user_profile",
                to="employees.employee",
            ),
        ),
        migrations.AddField(
            model_name="userprofile",
            name="full_name",
            field=models.CharField(blank=True, default="", max_length=255),
        ),
        migrations.AddField(
            model_name="userprofile",
            name="phone",
            field=models.CharField(blank=True, default="", max_length=30),
        ),
        migrations.AddField(
            model_name="userprofile",
            name="sub_branch",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.PROTECT,
                related_name="users",
                to="employees.subbranch",
            ),
        ),
        migrations.AddConstraint(
            model_name="userprofile",
            constraint=models.CheckConstraint(
                condition=models.Q(
                    ("directorate__isnull", True),
                    ("role", "ADMIN"),
                )
                | (
                    ~models.Q(("role", "ADMIN"))
                    & models.Q(("directorate__isnull", False))
                ),
                name="userprofile_role_directorate_consistency",
            ),
        ),
    ]
