from locust import HttpUser, task, between


class NEAUser(HttpUser):
    wait_time = between(1, 3)

    @task
    def check_backend(self):
        self.client.get("/api/csrf/")